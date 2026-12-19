'use strict';
const assert = require('node:assert/strict');
const https = require('node:https');
const { setTimeout: delay } = require('node:timers/promises');

async function streamRun({ workflowId, user, ca, input, onRun }) {
  const res = await new Promise((resolve, reject) => {
    const body = JSON.stringify({ input });
    const req = https.request({
      hostname: '127.0.0.1', port: 8088, servername: 'kfive.local', ca,
      path: '/api/v1/workflows/' + workflowId + '/runs', method: 'POST', signal: AbortSignal.timeout(150000),
      headers: { Host: 'kfive.local', authorization: 'Bearer ' + user.token, 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    }, resolve);
    req.on('error', reject);
    req.end(body);
  });
  let pending = '', bytes = 0;
  const frames = [];
  res.setEncoding('utf8');
  try {
    assert.equal(res.statusCode, 200);
    assert.match(res.headers['content-type'], /^text\/event-stream/);
    for await (const chunk of res) {
      bytes += Buffer.byteLength(chunk);
      assert.ok(bytes <= 2 * 1024 * 1024, 'SSE response exceeds verifier limit');
      pending += chunk;
      let boundary;
      while ((boundary = pending.indexOf('\n\n')) >= 0) {
        const block = pending.slice(0, boundary);
        pending = pending.slice(boundary + 2);
        const data = block.match(/^data: (.+)$/m)?.[1];
        if (!data) continue;
        if (data === '[DONE]') { frames.push({ type: 'done' }); continue; }
        const type = block.match(/^event: (.+)$/m)?.[1];
        const value = JSON.parse(data);
        frames.push({ type, value });
        if (type === 'run' && onRun) await onRun(value.run);
      }
    }
    assert.equal(pending.trim(), '');
    return frames;
  } finally { res.destroy(); }
}

async function verifyProjectWorkflow({ owner, other, ca, request, definition, checks }) {
  const catalog = (await request('/models', owner)).data;
  assert.equal(catalog.provider.id, 'ollama', 'This verifier requires local Ollama');
  assert.ok(catalog.models.some(model => [model.id, model.name].includes('phi3:latest')), 'Local Phi3 model missing');
  const resourceId = row => { const id = row.id || row._id; assert.match(id, /^[a-f\d]{24}$/); return id; };
  const project = (await request('/projects', owner, 'POST', { name: 'Workflow scope fixture' }, 201)).data.project;
  const projectId = resourceId(project);
  const projectPath = '/projects/' + projectId;
  let workflowId;
  const input = 'Reply with the single word KFive.';
  const projectDefinition = { ...definition, nodes: definition.nodes.map(node => node.type === 'prompt'
    ? { ...node, config: { template: '{{input}}', systemPrompt: 'Follow the requested response length.' } }
    : node) };
  try {
    const workflow = (await request('/workflows', owner, 'POST', { name: 'Project execution fixture', projectId, definition: projectDefinition }, 201)).data.workflow;
    workflowId = resourceId(workflow);
    assert.equal(workflow.projectId, projectId);
    const workflowPath = '/workflows/' + workflowId, runs = workflowPath + '/runs';
    const completed = await streamRun({ workflowId, user: owner, ca, input });
    const event = type => completed.find(frame => frame.type === type)?.value;
    const run = event('completed')?.run;
    assert.equal(run?.status, 'succeeded', event('error')?.code || 'A terminal success event is required');
    assert.equal(run.provider, 'ollama'); assert.equal(run.model, 'phi3:latest');
    assert.equal(run.input, input); assert.equal(run.projectId, projectId); assert.equal(run.workflowId, workflowId);
    assert.ok(run.output.trim());
    assert.equal(run.output, completed.filter(frame => frame.type === 'delta').map(frame => frame.value.content).join(''));
    assert.equal(completed.at(-1).type, 'done');
    const detail = runs + '/' + resourceId(run);
    assert.deepEqual((await request(detail, owner)).data.run, run);
    await request(detail, other, 'GET', undefined, 404);
    checks.push('Project Workflow streamed local Phi3 output through HTTPS and stored the matching input, output and model. Second owner could not read the run.');

    let cancelledId;
    const cancellation = await streamRun({ workflowId, user: owner, ca, input: 'Write an extended summary of the project planning process for an engineering team.',
      onRun: async active => {
        cancelledId = resourceId(active);
        const archived = (await request(projectPath + '/archive', owner, 'POST')).data.project;
        assert.equal(archived.status, 'archived');
        await request(runs + '/' + cancelledId + '/cancel', other, 'POST', undefined, 404);
        const result = (await request(runs + '/' + cancelledId + '/cancel', owner, 'POST')).data;
        assert.equal(result.idempotent, false, 'Cancellation must reach an active run');
      },
    });
    assert.ok(cancelledId);
    assert.equal(cancellation.find(frame => frame.type === 'error')?.value.code, 'WORKFLOW_RUN_CONFLICT');
    const cancelled = (await request(runs + '/' + cancelledId, owner)).data.run;
    assert.equal(cancelled.status, 'cancelled');
    assert.ok(cancelled.timeline.some(entry => entry.type === 'cancel_requested'));
    assert.ok(cancelled.timeline.some(entry => entry.type === 'cancelled'));
    assert.deepEqual((await request(detail, owner)).data.run, run);
    assert.equal((await request(runs, owner)).data.pagination.total, 2);
    for (const [route, method, body] of [[workflowPath,'PATCH',{name:'Archived write'}],[runs,'POST',{input}],[detail,'DELETE'],[workflowPath,'DELETE']]) {
      const response = await request(route, owner, method, body, 409);
      assert.equal(response.error.code, 'PROJECT_ARCHIVED');
    }
    checks.push('Archived project preserved both histories, allowed owner cancellation of an in-flight run, rejected a second owner’s cancellation and blocked changes, execution and deletion.');
  } finally {
    const restored = (await request(projectPath + '/restore', owner, 'POST')).data.project;
    assert.equal(restored.status, 'active');
    if (workflowId) {
      const base = '/workflows/' + workflowId, runs = base + '/runs';
      for (const run of (await request(runs, owner)).data.runs) {
        const detail = runs + '/' + resourceId(run);
        if (['queued', 'running', 'cancel-requested'].includes(run.status)) {
          await request(detail + '/cancel', owner, 'POST');
          const deadline = Date.now() + 30000;
          while (['queued', 'running', 'cancel-requested'].includes((await request(detail, owner)).data.run.status)) {
            assert.ok(Date.now() < deadline, 'Fixture cancellation timed out'); await delay(250);
          }
        }
        await request(detail, owner, 'DELETE');
      }
      await request(base, owner, 'DELETE');
    }
    const { confirmationToken } = (await request(projectPath + '/delete-confirmation', owner, 'POST')).data;
    await request(projectPath, owner, 'DELETE', { confirmationToken });
    await request(projectPath, owner, 'GET', undefined, 404);
    checks.push('Restored the fixture project, removed its run history and definition, and confirmed project deletion through the owner API.');
  }
}
module.exports = { streamRun, verifyProjectWorkflow };
