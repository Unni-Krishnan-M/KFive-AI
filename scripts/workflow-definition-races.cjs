'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setTimeout: delay } = require('node:timers/promises');
const { Types } = require('mongoose');
const { parseFrames } = require('./workflow-provider-limit-acceptance.cjs');

async function waitFor(test, description) {
  const deadline = performance.now() + 10000;
  while (performance.now() < deadline) {
    if (await test()) return;
    await delay(15);
  }
  throw new Error('Timed out waiting for ' + description);
}

function barrierPath(directory, pid, point) {
  return path.join(directory, 'definition-race-' + pid + '-' + point);
}

// Only the isolated fixture API calls this. Each hook delays a real storage
// operation at its call boundary, without changing its arguments or result.
exports.installBarriers = function installBarriers() {
  const { WorkflowRunModel } = require('../backend/dist/models/WorkflowRun');
  const { mongooseWorkflowRepository } = require('../backend/dist/services/workflowService');
  async function enter(point) {
    const file = barrierPath(process.cwd(), process.pid, point);
    if (!fs.existsSync(file)) return;
    fs.writeFileSync(file + '.entered', '');
    while (fs.existsSync(file)) await delay(10);
  }
  const runs = WorkflowRunModel.collection;
  const insert = runs.insertOne;
  runs.insertOne = async function (row, ...options) {
    if (row.admissionPending === true) await enter('before-insert');
    return insert.call(this, row, ...options);
  };
  const update = runs.findOneAndUpdate;
  runs.findOneAndUpdate = async function (filter, changes, ...options) {
    if (filter.admissionPending === true && changes.$unset?.admissionPending) await enter('before-publish');
    return update.call(this, filter, changes, ...options);
  };
  for (const [method, point] of [['deleteByOwnerAndId', 'before-delete'], ['updateByOwnerAndId', 'before-edit']]) {
    const original = mongooseWorkflowRepository[method];
    mongooseWorkflowRepository[method] = async function (...args) {
      await enter(point);
      return original.apply(this, args);
    };
  }
};

function hold(scratch, api, point) {
  const file = barrierPath(scratch, api.pid, point);
  fs.rmSync(file + '.entered', { force: true });
  fs.writeFileSync(file, '', { flag: 'wx' });
  return {
    reached: () => waitFor(() => fs.existsSync(file + '.entered'), point),
    release: () => fs.unlinkSync(file),
  };
}

function assertPrivate(response) {
  assert.doesNotMatch(JSON.stringify(response.body), /admissionVersion|admissionPending|executionLeaseUntil|quotaSlot/);
}
function assertAdmissionConflict(response) {
  assert.equal(response.status, 200);
  assert.match(response.contentType, /text\/event-stream/);
  const frames = parseFrames(response.body);
  assert.deepEqual(frames.map(frame => frame.type), ['error']);
  assert.equal(frames[0].value.code, 'WORKFLOW_RUN_CONFLICT');
}
function completed(response) {
  assertPrivate(response);
  assert.equal(response.status, 200);
  const frames = parseFrames(response.body);
  assert.equal(frames.at(-1).type, 'done');
  const run = frames.at(-2).value.run;
  assert.equal(run.status, 'succeeded');
  return run;
}
function assertCode(response, status, code) {
  assert.equal(response.status, status);
  assert.equal(response.body.error.code, code);
}

exports.exercise = async function exercise({ apis: [executor, peer], db, owner, value, scratch }, fixture, report) {
  const collection = db.collection('workflowruns');
  const definitions = db.collection('workflows');
  const calls = [];
  async function create(name) {
    const result = await peer.request('/workflows', owner.token, 'POST', { ...value, name });
    assert.equal(result.status, 201);
    const id = result.body.data.workflow.id;
    return { route: '/workflows/' + id, key: { ownerId: owner.id, workflowId: new Types.ObjectId(id) } };
  }
  function execute(api, workflow, input) {
    const promise = api.request(workflow.route + '/runs', owner.token, 'POST', { input }, 45000);
    promise.catch(() => {}); // An interrupted child can close the SSE connection before teardown.
    return promise;
  }
  const remove = (api, route) => api.request(route, owner.token, 'DELETE');
  const edit = (api, route, name) => api.request(route, owner.token, 'PATCH', { name });

  const deletedFirst = await create('Delete before insert');
  const firstSlot = (await definitions.findOne({ _id: deletedFirst.key.workflowId })).quotaSlot;
  const insert = hold(scratch, executor, 'before-insert');
  const denied = execute(executor, deletedFirst, 'deleted-first');
  await insert.reached();
  assert.equal((await remove(peer, deletedFirst.route)).status, 200);
  insert.release();
  assertAdmissionConflict(await denied);
  assert.equal(await collection.countDocuments(deletedFirst.key), 0);
  assert.deepEqual(fixture.calls, []);
  report.checks.push('Deletion completed after the executor read the definition and before its provisional insert. Admission returned one SSE conflict, made zero provider calls and left no retained run.');

  const admitted = await create('Admit after history scan');
  assert.equal((await definitions.findOne({ _id: admitted.key.workflowId })).quotaSlot, firstSlot);
  const deleting = hold(scratch, peer, 'before-delete');
  const lateDelete = remove(peer, admitted.route);
  await deleting.reached(); // Both peer history queries have already returned false.
  const executing = execute(executor, admitted, 'suspended-executor');
  await waitFor(() => fixture.calls.includes('suspended-executor'), 'the admitted provider request');
  calls.push('suspended-executor');
  deleting.release();
  assertCode(await lateDelete, 409, 'WORKFLOW_MUTATION_CONFLICT');
  assertCode(await remove(peer, admitted.route), 409, 'WORKFLOW_HAS_ACTIVE_RUNS');
  assertCode(await edit(peer, admitted.route, 'Lost edit'), 409, 'WORKFLOW_HAS_ACTIVE_RUNS');
  fixture.completeSuspendedRun(' finished');
  const success = completed(await executing);
  assert.equal(success.output, 'partial finished');
  assert.equal((await collection.findOne(admitted.key)).quotaSlot, 0);
  const detail = admitted.route + '/runs/' + success.id;
  assert.deepEqual((await peer.request(detail, owner.token)).body.data.run, success);
  assertCode(await remove(peer, admitted.route), 409, 'WORKFLOW_HAS_RUN_HISTORY');
  assert.equal((await remove(peer, detail)).status, 200);
  assert.equal((await remove(peer, admitted.route)).status, 200);
  report.checks.push('Deletion paused after seeing no history. A peer published a run and reached the provider. The stale delete and fresh edit/delete requests received conflicts. History was readable after completion, and removing it allowed the definition to be deleted. Both quota slots were reusable.');

  const edited = await create('Original revision');
  const editing = hold(scratch, peer, 'before-edit');
  const lateEdit = edit(peer, edited.route, 'Stale edit');
  await editing.reached();
  const first = completed(await execute(executor, edited, 'before-edit'));
  calls.push('before-edit');
  editing.release();
  assertCode(await lateEdit, 409, 'WORKFLOW_MUTATION_CONFLICT');
  assert.equal(first.workflow.revision, 1);
  const editingFirst = hold(scratch, executor, 'before-insert');
  const staleRun = execute(executor, edited, 'stale-snapshot');
  await editingFirst.reached();
  const updated = await edit(peer, edited.route, 'New revision');
  assert.equal(updated.status, 200);
  assertPrivate(updated);
  assert.equal(updated.body.data.workflow.revision, 2);
  editingFirst.release();
  assertAdmissionConflict(await staleRun);
  assert.equal(await collection.countDocuments(edited.key), 1);
  const fresh = completed(await execute(executor, edited, 'after-edit'));
  calls.push('after-edit');
  assert.equal(fresh.workflow.name, 'New revision');
  assert.equal(fresh.workflow.revision, 2);
  assert.deepEqual(fixture.calls, calls);
  report.checks.push('A stale edit received a conflict after admission, even after execution finished. An edit that won before insertion invalidated the old run snapshot. A new request executed the edited revision.');

  for (const crash of [false, true]) {
    const orphan = await create(crash ? 'Crashed admission' : 'Suspended admission');
    const publishing = hold(scratch, executor, 'before-publish');
    const pending = execute(executor, orphan, 'unpublished');
    await publishing.reached();
    const row = await collection.findOne({ ...orphan.key, admissionPending: true, status: 'queued' });
    assert.ok(row, 'Missing provisional queued row');
    const def = await definitions.findOne({ _id: orphan.key.workflowId });
    assert.equal(String(def.admissionVersion), String(row._id));
    const base = orphan.route + '/runs';
    const provisional = base + '/' + row._id;
    const listed = await peer.request(base, owner.token);
    assertPrivate(listed);
    assert.deepEqual(listed.body.data.runs, []);
    assert.equal(listed.body.data.pagination.total, 0);
    assert.equal((await peer.request(provisional, owner.token)).status, 404);
    assert.equal((await peer.request(provisional + '/cancel', owner.token, 'POST')).status, 404);
    assert.equal((await remove(peer, provisional)).status, 404);
    assertPrivate(await peer.request(orphan.route, owner.token));
    assertCode(await remove(peer, orphan.route), 409, 'WORKFLOW_HAS_ACTIVE_RUNS');
    assertCode(await edit(peer, orphan.route, 'Hidden admission'), 409, 'WORKFLOW_HAS_ACTIVE_RUNS');
    if (crash) {
      await executor.stop('SIGKILL');
      await assert.rejects(pending);
    } else {
      executor.pause();
    }
    try {
      await peer.stop();
      await peer.start();
      assert.deepEqual(await collection.findOne({ _id: row._id }), row);
      // Age only this unpublished fixture, then use the unmodified production recovery method.
      const aged = await collection.updateOne({ ...orphan.key, _id: row._id, admissionPending: true },
        [{ $set: { updatedAt: { $subtract: ['$$NOW', 120000] } } }]);
      assert.equal(aged.matchedCount, 1);
      await peer.stop();
      await peer.start();
      assert.equal(await collection.countDocuments(orphan.key), 0);
      const input = crash ? 'after-crash' : 'after-reaping';
      const replacement = completed(await execute(peer, orphan, input));
      calls.push(input);
      assert.notEqual(replacement.id, String(row._id));
      assert.equal((await collection.findOne(orphan.key)).quotaSlot, row.quotaSlot);
      if (!crash) {
        publishing.release();
        executor.resume();
        assertAdmissionConflict(await pending);
      } else await executor.start();
      assert.equal(await collection.countDocuments(orphan.key), 1);
      assert.equal(await collection.countDocuments({ _id: row._id }), 0);
      assert.deepEqual((await executor.request(base + '/' + replacement.id, owner.token)).body.data.run, replacement);
      assert.deepEqual(fixture.calls, calls);
    } finally {
      if (!crash) executor.resume();
    }
  }
  report.checks.push('Before publication, the provisional row blocked definition mutations but stayed absent from list, detail, cancel and delete routes. Peer recovery preserved fresh provisional rows and reaped individually aged fixtures. A suspended writer could not resurrect its row. SIGKILL before publication and a fresh API process also allowed exact slot reuse and preserved replacement history. Neither abandoned execution reached the provider.');
  const projectResponse = await peer.request('/projects', owner.token, 'POST', { name: 'Project archive race' });
  assert.equal(projectResponse.status, 201);
  const projectId = projectResponse.body.data.project.id ?? projectResponse.body.data.project._id;
  assert.match(projectId, /^[a-f0-9]{24}$/);
  const projectRoute = '/projects/' + projectId;
  const definition = await peer.request('/workflows', owner.token, 'POST', { ...value, projectId });
  assert.equal(definition.status, 201);
  const id = definition.body.data.workflow.id;
  const scoped = { route: '/workflows/' + id, key: { workflowId: new Types.ObjectId(id), ownerId: owner.id } };
  const before = hold(scratch, executor, 'before-insert');
  const archiveFirst = execute(executor, scoped, 'archive-won');
  await before.reached();
  assert.equal((await peer.request(projectRoute + '/archive', owner.token, 'POST')).body.data.project.status, 'archived');
  before.release();
  assertAdmissionConflict(await archiveFirst);
  assert.equal(await collection.countDocuments(scoped.key), 0);
  assert.deepEqual(fixture.calls, calls);
  assert.equal((await peer.request(projectRoute + '/restore', owner.token, 'POST')).body.data.project.status, 'active');
  const after = hold(scratch, executor, 'before-publish');
  const runFirst = execute(executor, scoped, 'admission-won');
  await after.reached();
  assert.equal((await peer.request(projectRoute + '/archive', owner.token, 'POST')).body.data.project.status, 'archived');
  after.release();
  const saved = completed(await runFirst);
  assert.deepEqual((await peer.request(scoped.route + '/runs/' + saved.id, owner.token)).body.data.run, saved);
  assert.deepEqual(fixture.calls, [...calls, 'admission-won']);
  report.checks.push('Archive won after initial validation and suppressed the provider call and history. After restore, an admission ordered before a second archive completed once and remained readable.');

};
