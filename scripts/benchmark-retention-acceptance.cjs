'use strict';
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const mongoose = require('mongoose');
const template = { jobId: 'retention-fixture', provider: 'ollama', activeOwnerSlot: false, status: 'succeeded',
  suite: { id: 'chat-core-v1', version: 1, promptCount: 3, repetitions: 2, totalCalls: 6 },
  model: { requested: { id: 'acceptance-fixture' } }, results: [], completedCalls: 0, passedCalls: 0,
  outputBytes: 0, revision: 1, timeline: [], queuedAt: new Date('2026-01-01T00:00:00Z') };

if (require.main === module) {
  if (!process.send || !process.env.KFIVE_BENCHMARK_ACCEPTANCE) throw new Error('Isolated contender only');
  process.once('message', async ({ ownerId, count, pause }) => {
    try {
      await mongoose.connect(process.env.MONGODB_URL);
      const { mongooseBenchmarkRunRepository: repository } = require('../backend/dist/services/benchmarkService');
      const results = [];
      for (let i = 0; i < count; i++) {
        try { const row = await repository.create({ ...template, ownerId }); results.push({ id: String(row._id) }); }
        catch (error) { if (error.code !== 'BENCHMARK_LIMIT_REACHED') throw error; results.push({ rejected: true }); }
      }
      process.send({ results });
      if (pause) return;
      await mongoose.disconnect(); process.disconnect();
    } catch (error) { process.send({ failure: error.code || error.message }); await mongoose.disconnect(); process.disconnect(); process.exitCode = 1; }
  });
}

async function verify({ env, report, stream, request, owner, ownerEmail, restart }) {
  Object.assign(process.env, env);
  const { BenchmarkRunModel, BENCHMARK_RETENTION_INDEX } = require('../backend/dist/models/BenchmarkRun');
  const { mongooseBenchmarkRunRepository: repository } = require('../backend/dist/services/benchmarkService');
  const { migrate } = require('./migrations/20261123-benchmark-retention-index.cjs');
  const children = new Set(); const owners = []; let apiOwner;
  const check = message => { report.checks.push(message); console.log(`PASS: ${message}`); };
  async function contender(ownerId, count, pause = false) {
    const child = fork(__filename, [], { env, cwd: '/tmp', stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    children.add(child); child.once('exit', () => children.delete(child));
    const exited = new Promise((resolve, reject) => child.once('exit', code => code === 0 || pause ? resolve() : reject(new Error('Contender failed'))));
    void exited.catch(() => undefined);
    const results = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Contender timed out')), 60_000);
      child.once('message', message => { clearTimeout(timer); message.failure ? reject(new Error(message.failure)) : resolve(message.results); });
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('exit', () => { clearTimeout(timer); reject(new Error('Contender exited before its response')); });
      child.send({ ownerId: String(ownerId), count, pause });
    });
    if (!pause) await exited;
    return { child, exited, results };
  }
  try {
    await mongoose.connect(env.MONGODB_URL); await BenchmarkRunModel.init();
    const collection = mongoose.connection.db.collection('benchmarkruns');
    const ownerId = new mongoose.Types.ObjectId(); const other = new mongoose.Types.ObjectId(); const over = new mongoose.Types.ObjectId();
    owners.push(ownerId, other, over);
    const { ProjectModel } = require('../backend/dist/models/Project');
    const project = await ProjectModel.create({ ownerId, name: 'Retention fixture project' });
    const legacy = Array.from({ length: 96 }, (_, i) => ({ _id: new mongoose.Types.ObjectId(), ...template, ownerId,
      ...(i % 2 ? { projectId: project._id } : {}),
      ...(i === 0 ? { retentionSlot: null } : i === 1 ? { retentionSlot: 1.5 } : {}) }));
    await collection.insertMany(legacy);
    await collection.dropIndex(BENCHMARK_RETENTION_INDEX);
    assert.equal((await migrate(mongoose.connection.db)).valid, false);
    await assert.rejects(() => repository.create({ ...template, ownerId: String(ownerId) }), /retention index/);
    assert.equal((await migrate(mongoose.connection.db, true)).valid, true);
    assert.equal((await migrate(mongoose.connection.db, true)).valid, true);
    assert.deepEqual(await collection.find({ ownerId }).toArray(), legacy);
    const outcomes = (await Promise.all(Array.from({ length: 8 }, () => contender(ownerId, 4)))).flatMap(value => value.results);
    assert.equal(outcomes.filter(row => row.id).length, 4); assert.equal(outcomes.filter(row => row.rejected).length, 28);
    assert.equal(await collection.countDocuments({ ownerId }), 100);
    assert.deepEqual(await collection.find({ _id: { $in: legacy.map(row => row._id) } }).toArray(), legacy);
    check('Eight independent Node writers contend for four remaining slots: exactly four admissions and 28 quota rejections; all 96 legacy/malformed-slot records across scopes remain unchanged; missing index fails closed and additive migration is idempotent');

    await collection.deleteOne({ _id: legacy[2]._id });
    const crash = await contender(ownerId, 1, true); assert.ok(crash.results[0].id);
    crash.child.kill('SIGKILL'); await crash.exited;
    assert.equal(await collection.countDocuments({ ownerId }), 100);
    await assert.rejects(() => repository.create({ ...template, ownerId: String(ownerId) }), error => error.code === 'BENCHMARK_LIMIT_REACHED');
    await repository.deleteTerminalByOwnerAndId(String(ownerId), crash.results[0].id);
    await repository.create({ ...template, ownerId: String(ownerId) });
    assert.equal(await collection.countDocuments({ ownerId }), 100);
    const otherResults = (await Promise.all(Array.from({ length: 8 }, () => contender(other, 20)))).flatMap(value => value.results);
    assert.equal(otherResults.filter(row => row.id).length, 100); assert.equal(otherResults.filter(row => row.rejected).length, 60);
    await collection.insertMany(Array.from({ length: 101 }, () => ({ ...template, ownerId: over })));
    await assert.rejects(() => repository.create({ ...template, ownerId: String(over) }), error => error.code === 'BENCHMARK_LIMIT_REACHED');
    assert.equal(await collection.countDocuments({ ownerId: over }), 101);
    assert.ok((await repository.list(String(other), undefined, 0, 25)).every(row => row.retentionSlot === undefined));
    check('Crash after insertion leaves a counted durable run; owner deletion releases capacity; independent owner fills exactly 100 slots under eight-process contention; pre-existing 101-record owner is preserved and refused new admission; slots stay private');

    apiOwner = (await mongoose.connection.db.collection('users').findOne({ email: ownerEmail }))._id;
    await collection.insertMany(Array.from({ length: 99 }, () => ({ ...template, ownerId: apiOwner })));
    const started = await stream('/benchmarks/runs/stream', owner, { start: true, first: true });
    assert.equal(started.run.status, 'queued'); assert.equal('retentionSlot' in started.run, false);
    const blocked = await stream('/benchmarks/runs/stream', owner, { start: true, first: true, allowRejectedStart: true });
    assert.equal(blocked.status, 409); assert.equal(blocked.body.error.code, 'BENCHMARK_LIMIT_REACHED');
    const active = await collection.findOne({ _id: new mongoose.Types.ObjectId(started.run.id) }); assert.equal(active.retentionSlot, 99);
    // No worker is started. Confirm the existing active-owner index still wins
    // when there is spare retention capacity.
    await collection.deleteOne({ ownerId: apiOwner, status: 'succeeded' });
    const busy = await stream('/benchmarks/runs/stream', owner, { start: true, first: true, allowRejectedStart: true });
    assert.equal(busy.status, 429); assert.equal(busy.body.error.code, 'BENCHMARK_BUSY');
    assert.equal(await collection.countDocuments({ ownerId: apiOwner }), 99);
    await request(`/benchmarks/runs/${started.run.id}/cancel`, owner, 'POST');
    check('Authenticated production API admits slot 100, rejects record 101 with stable 409 quota error, hides private slot, and preserves one-active-owner 429 without consuming a slot');
    const retained = await collection.find({ ownerId: { $in: owners } }).sort({ _id: 1 }).toArray();
    await restart();
    assert.deepEqual(await collection.find({ ownerId: { $in: owners } }).sort({ _id: 1 }).toArray(), retained);
    assert.equal((await migrate(mongoose.connection.db)).valid, true);
    await assert.rejects(() => repository.create({ ...template, ownerId: String(other) }), error => error.code === 'BENCHMARK_LIMIT_REACHED');
    const history = await request('/benchmarks/runs', owner);
    assert.equal(history.data.pagination.total, 99);
    check('MongoDB and production API restart preserve exact retained records and enforcing index; full-owner admission remains rejected and authenticated history recovers');
  } finally {
    await Promise.all([...children].map(child => new Promise(resolve => {
      child.once('exit', resolve); child.kill('SIGKILL');
    })));
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.db.collection('benchmarkruns').deleteMany({ ownerId: { $in: [...owners, ...(apiOwner ? [apiOwner] : [])] } });
      assert.equal(await mongoose.connection.db.collection('benchmarkruns').countDocuments({ ownerId: { $in: [...owners, ...(apiOwner ? [apiOwner] : [])] } }), 0);
      await mongoose.connection.db.collection('projects').deleteMany({ ownerId: { $in: owners } });
      assert.equal(await mongoose.connection.db.collection('projects').countDocuments({ ownerId: { $in: owners } }), 0);
      check('Exact fixture-owner benchmark records removed from isolated database');
    }
    await mongoose.disconnect();
  }
}
module.exports = { verify };
