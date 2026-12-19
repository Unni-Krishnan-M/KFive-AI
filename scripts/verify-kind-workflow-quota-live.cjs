'use strict';
const assert = require('node:assert/strict');
const https = require('node:https');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { execFileSync } = require('node:child_process');
const flags = process.argv.slice(2);
assert.ok(flags.includes('--allow-live-test') && flags.every(flag => ['--allow-live-test', '--project', '--boundaries', '--dataset', '--dataset-candidate'].includes(flag)),
  'Use --allow-live-test with optionally --project or --boundaries or --dataset');
const report = { status: 'RUNNING', startedAt: new Date().toISOString(), checks: [] };
const projectMode = process.argv.includes('--project');
const boundaryMode = process.argv.includes('--boundaries');
const candidateMode = flags.includes('--dataset-candidate');
const datasetMode = candidateMode || flags.includes('--dataset');
assert.ok([boundaryMode, projectMode, datasetMode].filter(Boolean).length <= 1, 'Run each acceptance mode separately');
const output = candidateMode ? 'output/verification/dataset-candidate-kind-ingress.json' : datasetMode ? 'output/verification/dataset-kind-ingress.json' : projectMode ? 'output/verification/workflow-project-kind-live.json'
  : boundaryMode ? 'output/verification/workflow-quota-boundaries-kind-live.json'
  : 'output/verification/workflow-quota-kind-live-20261211.json';
const save = () => fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
let ca;
const k = (...args) => execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', ...args], { encoding: 'utf8', timeout: 30000 }).trim();
function runtimeImage() {
  const pods = JSON.parse(k('get', 'pods', '-l', 'app.kubernetes.io/name=backend', '-o', 'json')).items
    .filter(pod => !pod.metadata.deletionTimestamp);
  assert.equal(pods.length, 1);
  const backend = pods[0].status.containerStatuses.find(container => container.name === 'backend');
  assert.ok(backend.ready && backend.imageID);
  return { image: backend.image, imageID: backend.imageID };
}
const protectedIds = () => Object.fromEntries(['pvc','secret'].map(type => [type,
  k('get', type, '-o', 'custom-columns=NAME:.metadata.name,UID:.metadata.uid', '--no-headers').split('\n').sort()]));
async function waitForRequestBudget() {
  // Allow room for cleanup when multiple acceptance modes run in the same rate window.
  const needed = boundaryMode ? 52 : projectMode || datasetMode ? 45 : 16;
  for (;;) {
    const headers = await new Promise((resolve, reject) => {
      const probe = https.request({ hostname: '127.0.0.1', port: 8088, servername: 'kfive.local', ca,
        headers: { Host: 'kfive.local' }, path: '/api/v1/workflows', method: 'HEAD', signal: AbortSignal.timeout(15000) }, res => {
        res.resume();
        if (res.statusCode === 401 || res.statusCode === 429) resolve(res.headers);
        else reject(new Error('Unexpected Workflow preflight status ' + res.statusCode));
      });
      probe.on('error', reject); probe.end();
    });
    if (headers['ratelimit-remaining'] === undefined || Number(headers['ratelimit-remaining']) >= needed) return;
    const seconds = Number(headers['retry-after'] ?? headers['ratelimit-reset']);
    assert.ok(Number(headers['ratelimit-limit']) > needed && Number.isInteger(seconds) && seconds >= 0 && seconds <= 900,
      'Insufficient request budget for this acceptance run');
    console.log('Waiting for the API request window to reset before creating fixtures (' + seconds + ' seconds)');
    await delay((seconds + 1) * 1000);
  }
}
function request(route, user, method='GET', body, expected=200) {
  return new Promise((resolve, reject) => {
    const bytes = body === undefined ? undefined : Buffer.from(JSON.stringify(body));
    const req = https.request({ hostname: '127.0.0.1', port: 8088, servername: 'kfive.local', ca, path: `/api/v1${route}`, method, signal: AbortSignal.timeout(15000),
      headers: { Host: 'kfive.local', ...(user ? { authorization: `Bearer ${user.token}` } : {}), ...(bytes ? { 'content-type': 'application/json', 'content-length': bytes.length } : {}) } }, res => {
      res.setEncoding('utf8');
      let text = ''; res.on('data', chunk => { text += chunk; if (text.length > 1024 * 1024) res.destroy(new Error('Response too large')); });
      res.on('error', reject); res.on('end', () => {
        try {
          assert.ok([expected].flat().includes(res.statusCode), `${method} ${route}: ${res.statusCode}`);
          resolve(JSON.parse(text));
        } catch (error) { reject(error); }
      });
    });
    req.on('error', reject); req.end(bytes);
  });
}
const definition = { nodes: [
  { id: 'input', type: 'input', label: 'Input', position: { x: 0, y: 0 }, config: {} },
  { id: 'prompt', type: 'prompt', label: 'Prompt', position: { x: 320, y: 0 }, config: { template: 'Summarize:\n{{input}}', systemPrompt: 'Be concise.' } },
  { id: 'llm', type: 'llm', label: 'LLM', position: { x: 640, y: 0 }, config: { model: 'phi3:latest', temperature: 0 } },
  { id: 'output', type: 'output', label: 'Output', position: { x: 960, y: 0 }, config: {} },
], edges: [
  { id: 'input-to-prompt', source: 'input', target: 'prompt' },
  { id: 'prompt-to-llm', source: 'prompt', target: 'llm' },
  { id: 'llm-to-output', source: 'llm', target: 'output' },
] };
const users = [];
async function register(role) {
  const nonce = crypto.randomBytes(8).toString('hex');
  const email = `kind-workflow-${role}-${nonce}@example.invalid`;
  const data = (await request('/auth/register', null, 'POST', { email, username: `wf_${role}_${nonce}`, password: `Kf!${crypto.randomBytes(24).toString('hex')}`, firstName: 'Workflow', lastName: 'Fixture' }, 201)).data;
  const user = { id: data.user._id, email, token: data.accessToken }; assert.match(user.id, /^[a-f\d]{24}$/); users.push(user);
  report.fixtures = users.map(({ id, email }) => ({ id, email })); save(); return user;
}
function raw(owner) {
  const script = `const m=require('mongoose');(async()=>{await m.connect(process.env.MONGODB_URL);const id=new m.Types.ObjectId(${JSON.stringify(owner.id)});const rows=await m.connection.db.collection('workflows').find({ownerId:id}).project({_id:1,quotaSlot:1}).toArray();console.log(JSON.stringify(rows));await m.disconnect()})().catch(()=>process.exit(1))`;
  return JSON.parse(k('exec', 'deployment/backend', '--', 'node', '-e', script));
}
async function cleanup(user) {
  const listed = (await request('/workflows', user)).data.workflows;
  for (const row of listed) await request(`/workflows/${row.id || row._id}`, user, 'DELETE');
  assert.equal(raw(user).length, 0);
  const script = `const m=require('mongoose'),a=require('node:assert/strict');(async()=>{await m.connect(process.env.MONGODB_URL);const db=m.connection.db,id=new m.Types.ObjectId(${JSON.stringify(user.id)}),email=${JSON.stringify(user.email)};a.equal(await db.collection('users').countDocuments({_id:id,email}),1);a.equal(await db.collection('workflows').countDocuments({ownerId:id}),0);a.equal(await db.collection('workflowruns').countDocuments({ownerId:id}),0);a.equal(await db.collection('datasets').countDocuments({ownerId:id}),0);a.equal((await db.collection('users').deleteOne({_id:id,email})).deletedCount,1);await m.disconnect()})().catch(()=>process.exit(1))`;
  k('exec', 'deployment/backend', '--', 'node', '-e', script);
}
(async () => {
  let before, failure;
  save();
  try {
    ca = fs.readFileSync(process.env.KFIVE_KIND_TLS_CERT_FILE);
    before = protectedIds();
    report.backend = runtimeImage(); save();
    if (candidateMode) require('./kind-dataset-acceptance.cjs').verifyCandidateImage(report.backend);
    await waitForRequestBudget();
    const owner = await register('owner'), other = await register('other');
    const created = (await request('/workflows', owner, 'POST', { name: 'Quota rollout fixture', definition }, 201)).data.workflow;
    const id = created.id || created._id; assert.match(id, /^[a-f\d]{24}$/); report.workflowId = id; save();
    assert.equal(created.quotaSlot, undefined);
    const rows = raw(owner); assert.equal(rows.length, 1); assert.equal(rows[0].quotaSlot, 0);
    const listed = (await request('/workflows', owner)).data.workflows;
    assert.equal(listed.length, 1); assert.equal(listed[0].quotaSlot, undefined);
    assert.equal((await request(`/workflows/${id}`, owner)).data.workflow.name, 'Quota rollout fixture');
    await request(`/workflows/${id}`, other, 'GET', undefined, 404);
    await request(`/workflows/${id}`, other, 'DELETE', undefined, 404);
    report.checks.push('Authenticated HTTPS create/read/list use private atomic slot; second owner cannot read or delete'); save();
    if (datasetMode) {
      await require('./kind-dataset-acceptance.cjs').verifyDataset({ owner, other, ca, request, report, candidateMode, k });
    }
    if (boundaryMode) {
      const { verifyQuotaBoundaries } = require('./kind-workflow-quota-boundaries.cjs');
      await verifyQuotaBoundaries({ owner, other, workflowId: id, definition, request, ca, checks: report.checks });
    }
    await request(`/workflows/${id}`, owner, 'DELETE');
    assert.equal(raw(owner).length, 0);
    report.checks.push('Owner deletion releases the slot');
    if (projectMode) {
      const { verifyProjectWorkflow } = require('./kind-project-workflow-acceptance.cjs');
      await verifyProjectWorkflow({ owner, other, ca, request, definition, checks: report.checks });
    }
  } catch (error) { failure = error; }
  finally {
    const cleanupErrors = [];
    for (const user of users) {
      try { await cleanup(user); } catch (error) { cleanupErrors.push(error.message); }
    }
    if (before) {
      try { assert.deepEqual(protectedIds(), before); } catch (error) { cleanupErrors.push(error.message); }
    }
    if (report.backend) {
      try { assert.deepEqual(runtimeImage(), report.backend); } catch (error) { cleanupErrors.push(error.message); }
    }
    if (cleanupErrors.length) {
      report.cleanupErrors = cleanupErrors;
      failure ??= new Error('Fixture cleanup or resource identity check failed');
    } else if (before && users.length) report.checks.push('Exact fixture accounts removed; PVC and Secret identities unchanged');
    report.status = failure ? 'FAIL' : 'PASS'; report.finishedAt = new Date().toISOString();
    if (failure) report.error = failure.message; save(); console.log(JSON.stringify({ status: report.status, checks: report.checks, error: report.error }));
    if (failure) process.exitCode = 1;
  }
})();
