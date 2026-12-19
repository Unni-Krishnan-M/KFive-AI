'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { streamRun } = require('./kind-project-workflow-acceptance.cjs');
const { withQuotaFixtures } = require('./kind-workflow-quota-fixtures.cjs');

async function verifyDefinitions({ request, owner, other, definition }) {
  const create = (user, expected) => request('/workflows', user, 'POST', {
    name: 'Boundary admission fixture', definition,
  }, expected);
  const attempts = await Promise.allSettled(Array.from({ length: 3 }, () => create(owner, [201, 409])));
  for (const result of attempts) if (result.status === 'rejected') throw result.reason;
  const responses = attempts.map(result => result.value);
  const admitted = responses.filter(result => result.success);
  assert.equal(admitted.length, 1);
  for (const result of responses.filter(result => !result.success)) assert.equal(result.error.code, 'WORKFLOW_LIMIT_REACHED');
  const full = (await request('/workflows', owner)).data.workflows;
  assert.equal(full.length, 100);
  assert.ok(full.every(row => row.quotaSlot === undefined));
  const independent = (await create(other, 201)).data.workflow;
  await request('/workflows/' + independent.id, other, 'DELETE');
  await request('/workflows/' + admitted[0].data.workflow.id, owner, 'DELETE');
  const replacement = (await create(owner, 201)).data.workflow;
  await request('/workflows/' + replacement.id, owner, 'DELETE');
}

async function verifyHistoryPages(request, owner, runsPath, expectedIds) {
  const remaining = new Set(expectedIds);
  assert.equal(remaining.size, 500);
  for (let page = 1; page <= 10; page++) {
    const { runs, pagination } = (await request(runsPath + '?page=' + page, owner)).data;
    assert.deepEqual(pagination, { page, totalPages: 10, pageSize: 50, total: 500 });
    assert.equal(runs.length, 50);
    for (const row of runs) {
      assert.ok(remaining.delete(row.id), 'Duplicate or unexpected run ID on history page ' + page);
      for (const key of ['quotaSlot', 'input', 'output', 'timeline']) assert.equal(row[key], undefined);
    }
  }
  assert.equal(remaining.size, 0, 'Expected history runs were missing');
  const invalid = await request(runsPath + '?page=11', owner, 'GET', undefined, 400);
  assert.equal(invalid.error.code, 'INVALID_WORKFLOW_RUN_INPUT');
}

async function verifyRuns({ owner, other, request, workflowId, ca }, seededRunIds) {
  const runsPath = '/workflows/' + workflowId + '/runs';
  const run = () => streamRun({ user: owner, ca, workflowId, input: 'Summarize in three words: Rain waters the garden.' });
  const success = async () => {
    const frames = await run();
    const result = frames.find(frame => frame.type === 'completed')?.value.run;
    assert.equal(result?.status, 'succeeded', frames.find(frame => frame.type === 'error')?.value.code || 'Missing completed run');
    assert.equal(result.quotaSlot, undefined);
    assert.equal(result.provider, 'ollama');
    assert.equal(result.model, 'phi3:latest');
    assert.ok(result.output.trim());
    assert.equal(frames.at(-1)?.type, 'done');
    return result.id;
  };
  const admittedId = await success();
  for (let i = 0; i < 2; i++) {
    const overflow = await run();
    assert.deepEqual(overflow.map(frame => frame.type), ['error']);
    assert.equal(overflow[0].value.code, 'WORKFLOW_RUN_LIMIT_REACHED');
  }
  await verifyHistoryPages(request, owner, runsPath, [...seededRunIds, admittedId]);
  await request(runsPath + '/' + admittedId, other, 'GET', undefined, 404);
  await request(runsPath + '/' + seededRunIds[0], owner, 'DELETE');
  const replacementId = await success();
  assert.notEqual(replacementId, admittedId);
  assert.equal((await request(runsPath, owner)).data.pagination.total, 500);
}

async function verifyQuotaBoundaries(context) {
  const { owner, workflowId, request, checks } = context;
  const models = (await request('/models', owner)).data;
  assert.equal(models.provider.id, 'ollama', 'Requires the local Ollama provider');
  assert.ok(models.models.some(model => [model.id, model.name].includes('phi3:latest')));
  const runsPath = '/workflows/' + workflowId + '/runs';
  try {
    await withQuotaFixtures(context, async ({ seededRunIds }) => {
      await verifyDefinitions(context);
      checks.push('From 99 definitions, three concurrent HTTPS creates admitted one and returned two quota conflicts. A second owner created independently and deletion allowed replacement.');
      await verifyRuns(context, seededRunIds);
      checks.push('Ten 50-run HTTPS history pages returned all 500 expected IDs exactly once with metadata only. Page 11 returned HTTP 400 with INVALID_WORKFLOW_RUN_INPUT.');
      checks.push('From 499 seeded terminal runs, local Phi3 completed run 500. Two attempts at capacity each returned one SSE quota error. Deleting a terminal run allowed a new successful run and restored the count to 500.');
    });
  } finally {
    // The seed helper removes its rows first. Only API-created runs on this new workflow remain.
    const history = (await request(runsPath, owner)).data;
    assert.ok(history.pagination.total <= 4, 'Unexpected fixture history after seed cleanup');
    for (const row of history.runs) {
      const detail = runsPath + '/' + row.id;
      const active = state => ['queued', 'running', 'cancel-requested'].includes(state);
      if (active(row.status)) {
        await request(detail + '/cancel', owner, 'POST');
        const deadline = Date.now() + 30000;
        while (active((await request(detail, owner)).data.run.status)) {
          assert.ok(Date.now() < deadline, 'Fixture cancellation timed out');
          await delay(250);
        }
      }
      await request(detail, owner, 'DELETE');
    }
    assert.equal((await request(runsPath, owner)).data.pagination.total, 0);
  }
}

module.exports = { verifyQuotaBoundaries };
