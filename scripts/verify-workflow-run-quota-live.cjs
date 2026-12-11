'use strict';
const a = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const crypto = require('node:crypto'), { execFileSync, fork } = require('node:child_process');
const mongoose = require('mongoose');
const definition = {
  nodes: [
    { id: 'input', type: 'input', label: 'Input', position: { x: 0, y: 0 }, config: {} },
    { id: 'prompt', type: 'prompt', label: 'Prompt', position: { x: 320, y: 0 }, config: { template: '{{input}}', systemPrompt: 'Be concise.' } },
    { id: 'llm', type: 'llm', label: 'LLM', position: { x: 640, y: 0 }, config: { model: 'fixture', temperature: 0 } },
    { id: 'output', type: 'output', label: 'Output', position: { x: 960, y: 0 }, config: {} },
  ],
  edges: [
    { id: 'input-to-prompt', source: 'input', target: 'prompt' },
    { id: 'prompt-to-llm', source: 'prompt', target: 'llm' },
    { id: 'llm-to-output', source: 'llm', target: 'output' },
  ],
};
const value = { workflowId: new mongoose.Types.ObjectId('64b000000000000000000201'), workflowSnapshot: { name: 'Quota fixture', schemaVersion: 1, revision: 1, definition }, input: 'fixture', status: 'queued', output: '', outputBytes: 0, outputTruncated: false, timeline: [], queuedAt: new Date() };
if (process.argv.includes('--child')) {
  process.once('message', async ({ ownerId }) => {
    try {
      await mongoose.connect(process.env.MONGODB_URL, { autoIndex: false });
      const { mongooseWorkflowRunRepository: repository } = require('../backend/dist/services/workflowRunService');
      const results = [];
      for (let i = 0; i < 4; i++) {
        try { const row = await repository.create({ ...value, ownerId }); results.push({ id: String(row._id) }); }
        catch (error) { if (error.code !== 'WORKFLOW_RUN_LIMIT_REACHED') throw error; results.push({ rejected: true }); }
      }
      await mongoose.disconnect(); process.send({ results }); process.disconnect();
    } catch (error) { await mongoose.disconnect(); process.send({ error: error.message }); process.disconnect(); process.exitCode = 1; }
  });
} else {
  a.deepEqual(process.argv.slice(2), ['--allow-live-test']);
  const nonce = crypto.randomBytes(8).toString('hex'), label = `kfive-workflow-run-quota-${nonce}`;
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), label)), children = new Set();
  const report = { status: 'RUNNING', startedAt: new Date().toISOString(), checks: [] };
  const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60000 }).trim();
  let container, network, beforeVolumes;
  function volumes() { const names = docker('volume', 'ls', '-q').split('\n').filter(Boolean); return names.length ? Object.fromEntries(JSON.parse(docker('volume', 'inspect', ...names)).map(v => [v.Name, [v.CreatedAt, v.Mountpoint]])) : {}; }
  function contend(ownerId) {
    return new Promise((resolve, reject) => {
      const child = fork(__filename, ['--child'], { cwd: scratch, env: process.env, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
      children.add(child); let results;
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('Contender timeout')); }, 60000);
      child.once('error', error => { clearTimeout(timer); reject(error); });
      child.once('message', message => { results = message; });
      child.once('exit', code => { clearTimeout(timer); children.delete(child); if (code || !results || results.error) reject(Error(results?.error || 'Contender failed')); else resolve(results.results); });
      child.send({ ownerId });
    });
  }
  async function main() {
    beforeVolumes = volumes();
    network = docker('network', 'create', '--internal', '--label', `kfive.acceptance=${nonce}`, label);
    const directory = path.join(scratch, 'mongo'); fs.mkdirSync(directory, { mode: 0o700 });
    container = docker('run', '-d', '--pull', 'never', '--init', '--name', label, '--label', `kfive.acceptance=${nonce}`, '--network', label,
      '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true', '--memory', '512m', '--memory-swap', '512m', '--cpus', '1', '--pids-limit', '128',
      '--mount', `type=bind,src=${directory},dst=/data/db`, '--entrypoint', 'mongod', 'mongo:7', '--bind_ip_all');
    const info = JSON.parse(docker('inspect', container))[0]; report.mongoImage = info.Image;
    Object.assign(process.env, { NODE_ENV: 'test', MONGODB_URL: `mongodb://${info.NetworkSettings.Networks[label].IPAddress}:27017/workflow_run_quota_acceptance`, REDIS_URL: 'redis://127.0.0.1:1',
      AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:1', JWT_SECRET: crypto.randomBytes(48).toString('hex'), JWT_REFRESH_SECRET: crypto.randomBytes(48).toString('hex') });
    await mongoose.connect(process.env.MONGODB_URL, { autoIndex: false });
    const db = mongoose.connection.db, collection = db.collection('workflowruns');
    const ownerId = new mongoose.Types.ObjectId(), otherOwner = new mongoose.Types.ObjectId();
    const legacy = Array.from({ length: 496 }, (_, i) => ({ _id: new mongoose.Types.ObjectId(), ...value, ownerId, ...(i % 2 ? { projectId: new mongoose.Types.ObjectId() } : {}) }));
    await collection.insertMany(legacy);
    const { migrate } = require('./migrations/20261210-workflow-run-quota-index.cjs');
    const { mongooseWorkflowRunRepository: repository } = require('../backend/dist/services/workflowRunService');
    a.equal((await migrate(db)).valid, false);
    await a.rejects(repository.create({ ...value, ownerId: String(ownerId) }), /quota index/);
    a.equal((await migrate(db, true)).valid, true); a.equal((await migrate(db, true)).valid, true);
    a.deepEqual(await collection.find({ ownerId }).toArray(), legacy);
    report.checks.push('Missing index fails closed; read-only inspection and idempotent additive index migration preserve 496 legacy run snapshots across project/global scopes');
    const batches = await Promise.allSettled(Array.from({ length: 8 }, () => contend(String(ownerId))));
    for (const batch of batches) if (batch.status === 'rejected') throw batch.reason;
    const results = batches.flatMap(batch => batch.value);
    a.equal(results.filter(row => row.id).length, 4); a.equal(results.filter(row => row.rejected).length, 28);
    a.equal(await collection.countDocuments({ ownerId }), 500);
    const admitted = await collection.find({ ownerId, quotaSlot: { $exists: true } }).toArray();
    a.deepEqual(admitted.map(row => row.quotaSlot).sort((x, y) => x - y), [496, 497, 498, 499]);
    a.deepEqual(await collection.find({ _id: { $in: legacy.map(row => row._id) } }).toArray(), legacy);
    const deletedSlot = admitted[0].quotaSlot;
    a.equal(await repository.deleteTerminalByOwnerWorkflowAndId(String(ownerId), String(value.workflowId), String(admitted[0]._id)), null);
    await a.rejects(repository.create({ ...value, ownerId: String(ownerId) }), { code: 'WORKFLOW_RUN_LIMIT_REACHED' });
    await repository.transition(String(ownerId), String(admitted[0]._id), ['queued'], { status: 'interrupted' });
    a.ok(await repository.deleteTerminalByOwnerWorkflowAndId(String(ownerId), String(value.workflowId), String(admitted[0]._id)));
    const replacement = await repository.create({ ...value, ownerId: String(ownerId) });
    a.equal((await collection.findOne({ _id: replacement._id })).quotaSlot, deletedSlot);
    await repository.create({ ...value, ownerId: String(otherOwner) });
    a.equal(await collection.countDocuments({ ownerId }), 500); a.equal(await collection.countDocuments({ ownerId: otherOwner }), 1);
    report.checks.push('Eight independent production-repository processes: exactly four admissions and 28 quota rejections; active deletion refused without freeing capacity; terminal deletion releases one slot; another owner has independent capacity');
    await mongoose.disconnect(); docker('restart', container); await mongoose.connect(process.env.MONGODB_URL, { autoIndex: false });
    await a.rejects(repository.create({ ...value, ownerId: String(ownerId) }), { code: 'WORKFLOW_RUN_LIMIT_REACHED' });
    a.equal(await mongoose.connection.db.collection('workflowruns').countDocuments({ ownerId }), 500);
    report.checks.push('Mongo restart preserves the enforcing index and full-owner rejection');
    await require('./migrations/20261210-workflow-quota-index.cjs').migrate(mongoose.connection.db, true);
    report.checks.push(await require('./workflow-quota-api-acceptance.cjs').verify({ scratch, definition, db: mongoose.connection.db, runQuota: true }));
    report.status = 'PASS';
  }
  (async () => {
    try { await main(); } catch (error) { report.status = 'FAIL'; report.error = error.message; process.exitCode = 1; }
    finally {
      try {
        for (const child of children) child.kill('SIGKILL');
        await mongoose.disconnect();
        if (container) { a.equal(JSON.parse(docker('inspect', container))[0].Config.Labels['kfive.acceptance'], nonce); docker('rm', '-f', '-v', container); }
        if (network) { a.equal(JSON.parse(docker('network', 'inspect', network))[0].Labels['kfive.acceptance'], nonce); docker('network', 'rm', network); }
        a.equal(docker('ps', '-aq', '--filter', `label=kfive.acceptance=${nonce}`), '');
        if (beforeVolumes) a.deepEqual(volumes(), beforeVolumes);
        report.checks.push('Exact fixture container/network removed; Docker volume inventory preserved');
      } catch (error) { report.status = 'FAIL'; report.cleanupError = error.message; process.exitCode = 1; }
      report.finishedAt = new Date().toISOString();
      fs.writeFileSync(path.join(__dirname, '../output/verification/workflow-run-quota-live.json'), JSON.stringify(report, null, 2) + '\n');
      console.log(JSON.stringify(report, null, 2));
    }
  })();
}
