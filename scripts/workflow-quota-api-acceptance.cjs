'use strict';
const a = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { fork } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const mongoose = require('mongoose');

// Each fixture replica loads the compiled production app with the same database and token keys.
if (process.argv.includes('--api')) {
  (async () => {
    await mongoose.connect(process.env.MONGODB_URL, { autoIndex: false });
    const { createApp } = require('../backend/dist/app');
    const { getEnvironment } = require('../backend/dist/config/environment');
    if (process.argv.includes('--definition-races')) require('./workflow-definition-races.cjs').installBarriers();
    const recovered = process.argv.includes('--recover-workflows')
      ? await require('../backend/dist/services/workflowRunService').workflowRunService.recoverInterrupted()
      : undefined;
    const server = createApp(getEnvironment()).listen(0, '127.0.0.1', () => process.send({ port: server.address().port, recovered }));
    process.once('SIGTERM', async () => {
      server.close(); server.closeAllConnections(); await mongoose.disconnect(); process.exit(0);
    });
  })().catch(() => { console.error('Workflow acceptance app failed'); process.exit(1); });
}

function fixtureApi(scratch, recoverWorkflows, definitionRaces) {
  let api, base;
  async function start() {
    const fd = fs.openSync(path.join(scratch, 'workflow-api.log'), 'a', 0o600);
    const args = recoverWorkflows ? ['--api', '--recover-workflows'] : ['--api'];
    if (definitionRaces) args.push('--definition-races');
    api = fork(__filename, args, { cwd: scratch, env: process.env, stdio: ['ignore', fd, fd, 'ipc'] });
    fs.closeSync(fd);
    const message = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Workflow API startup timeout')), 30000);
      api.once('message', value => { clearTimeout(timer); resolve(value); });
      api.once('error', error => { clearTimeout(timer); reject(error); });
      api.once('exit', () => { clearTimeout(timer); reject(Error('Workflow API exited during startup')); });
    });
    a.ok(Number.isInteger(message.port)); base = `http://127.0.0.1:${message.port}/api/v1`;
    return message.recovered;
  }
  async function stop(signal = 'SIGTERM') {
    if (!api || api.exitCode !== null || api.signalCode !== null) return;
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { api.kill('SIGKILL'); reject(Error('Workflow API shutdown timeout')); }, 10000);
      api.once('exit', () => { clearTimeout(timer); resolve(); }); api.kill(signal);
    });
  }
  async function request(route, token, method = 'GET', body, timeoutMs = 15000) {
    const response = await fetch(base + route, { method, signal: AbortSignal.timeout(timeoutMs),
      headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const contentType = response.headers.get('content-type') || '';
    return { status: response.status, contentType, body: contentType.includes('text/event-stream') ? await response.text() : await response.json() };
  }
  function pause() { a.ok(api?.kill('SIGSTOP')); }
  function resume() { a.ok(api?.kill('SIGCONT')); }
  return { start, stop, request, pause, resume, get pid() { return api.pid; } };
}

exports.verify = async function verify({ scratch, definition, db, runQuota = false, exercise, twoApis = false, definitionRaces = false }) {
  const first = fixtureApi(scratch, twoApis, definitionRaces);
  const second = twoApis ? fixtureApi(scratch, true, definitionRaces) : undefined;
  const { start, stop, request } = first;
  async function register() {
    const nonce = randomBytes(8).toString('hex');
    const result = await request('/auth/register', null, 'POST', { username: `wf_${nonce}`, email: `wf-${nonce}@example.invalid`, password: `Kf!${randomBytes(24).toString('base64url')}`, firstName: 'Workflow', lastName: 'Acceptance' });
    a.equal(result.status, 201); const token = result.body.data.accessToken;
    const user = await db.collection('users').findOne({ email: `wf-${nonce}@example.invalid` }); a.ok(user);
    return { token, id: user._id };
  }
  try {
    await start(); const owner = await register(), stranger = await register();
    const value = { name: 'API quota fixture', description: '', definition };
    if (second) await second.start();
    if (exercise) return await exercise({ request, owner, stranger, value, db, scratch, apis: [first, second] });
    if (runQuota) {
      const create = await request('/workflows', owner.token, 'POST', value); a.equal(create.status, 201);
      const workflowId = create.body.data.workflow.id, route = `/workflows/${workflowId}/runs`;
      const snapshot = { name: value.name, schemaVersion: 1, revision: 1, definition };
      const rows = Array.from({ length: 500 }, (_, i) => ({
        _id: new mongoose.Types.ObjectId(), ownerId: owner.id, workflowId: new mongoose.Types.ObjectId(workflowId),
        workflowSnapshot: snapshot, input: 'private fixture input', status: i === 0 ? 'queued' : 'succeeded',
        output: 'private fixture output', outputBytes: 22, outputTruncated: false, timeline: [], queuedAt: new Date(),
      }));
      await db.collection('workflowruns').insertMany(rows);
      async function rejectFull() {
        const result = await request(route, owner.token, 'POST', { input: 'quota boundary' });
        a.equal(result.status, 200); a.match(result.contentType, /text\/event-stream/);
        const events = result.body.split('\n\n').filter(Boolean);
        a.equal(events.length, 1); a.match(events[0], /^event: error\n/);
        const data = JSON.parse(events[0].split('\n').find(line => line.startsWith('data: ')).slice(6));
        a.equal(data.code, 'WORKFLOW_RUN_LIMIT_REACHED');
        a.equal(await db.collection('workflowruns').countDocuments({ ownerId: owner.id }), 500);
      }
      a.equal((await request(route, null, 'POST', { input: 'no auth' })).status, 401);
      await rejectFull(); await rejectFull(); // The first rejection must release the local lease.
      const listed = await request(route, owner.token); a.equal(listed.status, 200);
      a.equal(listed.body.data.pagination.total, 500); a.equal(listed.body.data.runs.length, 50);
      a.equal(JSON.stringify(listed.body).includes('quotaSlot'), false);
      const terminalRoute = `${route}/${rows[1]._id}`;
      const beforeRestart = await request(terminalRoute, owner.token); a.equal(beforeRestart.status, 200);
      a.equal('quotaSlot' in beforeRestart.body.data.run, false);
      for (const [target, method, body] of [[route, 'GET'], [terminalRoute, 'GET'], [terminalRoute, 'DELETE'], [route, 'POST', { input: 'forged' }]]) {
        a.equal((await request(target, stranger.token, method, body)).status, 404);
      }
      a.equal((await request(`${route}/${rows[0]._id}`, owner.token, 'DELETE')).status, 409);
      await rejectFull();
      await stop(); await start(); await rejectFull();
      a.deepEqual((await request(terminalRoute, owner.token)).body, beforeRestart.body);
      a.equal((await request(terminalRoute, owner.token, 'DELETE')).status, 200);
      a.equal(await db.collection('workflowruns').countDocuments({ ownerId: owner.id }), 499);
      // Refill through the production repository without triggering provider work.
      const { mongooseWorkflowRunRepository } = require('../backend/dist/services/workflowRunService');
      const { _id, ...replacement } = rows[1];
      await mongooseWorkflowRunRepository.create(replacement);
      await rejectFull();
      a.deepEqual(await db.collection('workflowruns').find({ _id: { $in: rows.filter((_, i) => i !== 1).map(row => row._id) } }).toArray(), rows.filter((_, i) => i !== 1));
      return 'Authenticated compiled production run routes: full-owner SSE error and repeated lease release, missing auth 401, second-owner list/read/delete/create 404, 50-record page/500 total, private slot omission, active deletion 409, exact detail across API restart, terminal API deletion and repository refill; 499 retained legacy snapshots unchanged; no successful provider execution tested';
    }
    const legacy = Array.from({ length: 99 }, () => ({ _id: new mongoose.Types.ObjectId(), ...value, ownerId: owner.id, schemaVersion: 1, revision: 1 }));
    await db.collection('workflows').insertMany(legacy);
    a.equal((await request('/workflows', null, 'POST', value)).status, 401);
    const results = await Promise.all(Array.from({ length: 4 }, () => request('/workflows', owner.token, 'POST', value)));
    a.equal(results.filter(r => r.status === 201).length, 1);
    const rejected = results.filter(r => r.status === 409); a.equal(rejected.length, 3);
    for (const r of rejected) a.equal(r.body.error.code, 'WORKFLOW_LIMIT_REACHED');
    const created = results.find(r => r.status === 201).body.data.workflow;
    a.ok(created.id); a.equal('quotaSlot' in created, false);
    const listed = await request('/workflows', owner.token); a.equal(listed.status, 200); a.equal(listed.body.data.count, 100);
    a.equal(JSON.stringify(listed.body).includes('quotaSlot'), false);
    for (const method of ['GET', 'DELETE']) a.equal((await request(`/workflows/${created.id}`, stranger.token, method)).status, 404);
    const foreignList = await request('/workflows', stranger.token); a.equal(foreignList.body.data.count, 0);
    a.equal((await request('/workflows', stranger.token, 'POST', value)).status, 201);
    await stop(); await start();
    const full = await request('/workflows', owner.token, 'POST', value); a.equal(full.status, 409); a.equal(full.body.error.code, 'WORKFLOW_LIMIT_REACHED');
    const restored = await request(`/workflows/${created.id}`, owner.token); a.equal(restored.status, 200); a.deepEqual(restored.body.data.workflow, created);
    a.equal((await request(`/workflows/${created.id}`, owner.token, 'DELETE')).status, 200);
    const replacement = await request('/workflows', owner.token, 'POST', value); a.equal(replacement.status, 201); a.equal('quotaSlot' in replacement.body.data.workflow, false);
    a.equal(await db.collection('workflows').countDocuments({ ownerId: owner.id }), 100);
    a.deepEqual(await db.collection('workflows').find({ _id: { $in: legacy.map(row => row._id) } }).toArray(), legacy);
    return 'Compiled production app with real registration/access-token middleware: concurrent 100-definition boundary returns one 201/three WORKFLOW_LIMIT_REACHED 409s, missing auth 401, second-owner read/delete 404 and separate list/capacity, private slot omission, API restart persistence and deletion/reuse; all 99 legacy records unchanged';
  } finally {
    try { await second?.stop(); } finally { await stop(); }
  }
};
