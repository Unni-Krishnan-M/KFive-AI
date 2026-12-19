'use strict';

const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { parseFrames } = require('./workflow-provider-limit-acceptance.cjs');

async function waitFor(predicate, message, timeoutMs = 10000, intervalMs = 25) {
  const until = Date.now() + timeoutMs;
  do {
    if (await predicate()) return;
    await delay(intervalMs);
  } while (Date.now() < until);
  throw new Error(message);
}

function verifyBusy(response) {
  if (response.status === 429) {
    assert.equal(response.body.error.code, 'WORKFLOW_RUN_BUSY');
    return;
  }
  assert.equal(response.status, 200);
  assert.match(response.contentType, /text\/event-stream/);
  const frames = parseFrames(response.body);
  assert.deepEqual(frames.map(frame => frame.type), ['error']);
  assert.equal(frames[0].value.code, 'WORKFLOW_RUN_BUSY');
}

function verifySuccess(response) {
  assert.equal(response.status, 200);
  assert.match(response.contentType, /text\/event-stream/);
  const frames = parseFrames(response.body);
  const run = frames.find(frame => frame.type === 'completed')?.value.run;
  assert.equal(run?.status, 'succeeded');
  assert.equal(run.output, 'ok');
  assert.equal(frames.at(-1).type, 'done');
  return run;
}

async function exerciseExpiry({ db, executor, peer, owner, routes, fixture, report }) {
  const [route, otherRoute] = routes;
  const runs = db.collection('workflowruns');
  const pending = executor.request(route, owner.token, 'POST', { input: 'suspended-executor' }, 60000);
  // The caller stops both API children on failure. Handle a client rejection during that cleanup.
  pending.catch(() => {});
  await waitFor(() => fixture.calls.includes('suspended-executor'), 'Executor did not reach provider');
  const row = await runs.findOne({ ownerId: owner.id, status: 'running', input: 'suspended-executor' });
  assert.ok(row?.executionLeaseUntil instanceof Date, 'Started execution has no Mongo lease');
  const detail = route + '/' + row._id;

  // Wait for a renewal before pausing so a startup reconciliation actually encounters a healthy peer.
  await waitFor(() => runs.findOne({ _id: row._id, executionLeaseUntil: { $gt: row.executionLeaseUntil } }),
    'Executor failed to renew its initial lease', 10000, 100);
  executor.pause();
  let suspended = true;
  try {
    await peer.stop();
    assert.equal(await peer.start(), 0);
    const active = (await peer.request(detail, owner.token)).body.data.run;
    assert.equal(active.status, 'running');
    assert.equal('executionLeaseUntil' in active, false);
    verifyBusy(await peer.request(otherRoute, owner.token, 'POST', { input: 'before-expiry' }));

    // Use MongoDB's own deadline and clock, without altering any lease or accelerating the local monitor.
    await waitFor(() => runs.findOne({ _id: row._id, status: 'running',
      $expr: { $lte: ['$executionLeaseUntil', '$$NOW'] } }), 'Mongo lease never expired', 25000, 150);
    assert.ok(!fixture.closed.has('suspended-executor'));
    await peer.stop();
    assert.equal(await peer.start(), 1);
    const interrupted = (await peer.request(detail, owner.token)).body.data.run;
    assert.equal(interrupted.status, 'interrupted');
    assert.equal(interrupted.error.code, 'WORKFLOW_INTERRUPTED');
    assert.equal(interrupted.timeline.filter(event => event.code === 'WORKFLOW_INTERRUPTED').length, 1);
    const replacement = verifySuccess(await peer.request(otherRoute, owner.token, 'POST', { input: 'after-expiry' }));
    assert.notEqual(replacement.id, String(row._id));
    assert.equal(await runs.countDocuments({ ownerId: owner.id, input: 'suspended-executor' }), 1);

    const late = 'late content buffered while the old executor was paused';
    fixture.completeSuspendedRun(late);
    executor.resume();
    suspended = false;
    const response = await pending;
    assert.equal(response.status, 200);
    const frames = parseFrames(response.body);
    assert.equal(frames.at(-1).type, 'error');
    assert.equal(frames.at(-1).value.code, 'WORKFLOW_INTERRUPTED');
    assert.ok(!frames.some(frame => ['completed', 'done'].includes(frame.type)));
    assert.ok(!response.body.includes(late));
    assert.deepEqual((await executor.request(detail, owner.token)).body.data.run, interrupted);
    assert.deepEqual((await peer.request(otherRoute + '/' + replacement.id, owner.token)).body.data.run, replacement);
    assert.equal(fixture.calls.filter(input => input === 'suspended-executor').length, 1);
    assert.ok(!fixture.calls.includes('before-expiry'));
    report.checks.push('A continuing executor renewed its Mongo lease. Restarting its peer preserved that fresh run and owner exclusion. After the executor was suspended through actual Mongo lease expiry, a peer restart recovered exactly one interrupted run, and a replacement succeeded. Late provider output buffered before the original executor resumed produced no delta or completion and left both histories unchanged.');
  } finally {
    if (suspended) executor.resume();
  }
}

async function exerciseLegacyRecovery({ db, peer, owner, stranger, fixture, report }) {
  const runs = db.collection('workflowruns');
  const createLegacyRun = async (user, status, updatedAt) => {
    const { _id: workflowId } = await db.collection('workflows').findOne({ ownerId: user.id });
    const { workflowSnapshot } = await runs.findOne({ workflowId, ownerId: user.id });
    return { workflowId, ownerId: user.id, workflowSnapshot, input: 'legacy',
      status, output: '', outputBytes: 0, outputTruncated: false, timeline: [],
      queuedAt: updatedAt, createdAt: updatedAt, updatedAt };
  };
  const callsBefore = [...fixture.calls];
  const stale = await createLegacyRun(owner, 'cancel-requested', new Date(Date.now() - 120000));
  const fresh = await createLegacyRun(stranger, 'queued', new Date());
  const { insertedIds } = await runs.insertMany([stale, fresh]);
  await peer.stop();
  assert.equal(await peer.start(), 1);
  const recovered = await runs.findOne({ _id: insertedIds[0] });
  assert.equal(recovered.status, 'interrupted');
  assert.equal(recovered.error.code, 'WORKFLOW_INTERRUPTED');
  assert.equal(recovered.timeline.filter(event => event.code === 'WORKFLOW_INTERRUPTED').length, 1);
  assert.deepEqual(await runs.findOne({ _id: insertedIds[1] }), { ...fresh, _id: insertedIds[1] });
  assert.deepEqual(fixture.calls, callsBefore);
  report.checks.push('Startup reconciliation interrupted a stale pre-lease active history, preserved a fresh unclaimed history exactly, and issued no provider request for either.');
}

exports.exerciseCoordination = async function exerciseCoordination({ apis, owner, stranger, value, db }, fixture, report) {
  const workflow = async (api, token) => {
    const response = await api.request('/workflows', token, 'POST', value);
    assert.equal(response.status, 201);
    return '/workflows/' + response.body.data.workflow.id + '/runs';
  };
  const ownerRoutes = await Promise.all(apis.map(api => workflow(api, owner.token)));
  const strangerRoute = await workflow(apis[0], stranger.token);
  const inputs = ['race-a', 'race-b'];
  const pending = apis.map((api, i) => api.request(ownerRoutes[i], owner.token, 'POST', { input: inputs[i] }, 45000));
  // An assertion can fail before the admitted request finishes. Observe both rejections during teardown.
  const settled = Promise.allSettled(pending);
  let suspended;
  try {
    await waitFor(() => fixture.calls.length > 0, 'Neither run reached the provider');
    const admittedIndex = inputs.indexOf(fixture.calls[0]);
    assert.ok(admittedIndex >= 0);
    const peerIndex = 1 - admittedIndex, remote = apis[peerIndex];
    const ownerRoute = ownerRoutes[admittedIndex], otherRoute = ownerRoutes[peerIndex];
    const rejected = await Promise.race([
      pending[peerIndex],
      delay(8000, undefined, { ref: false }).then(() => { throw Error('Second Workflow execution was not rejected'); }),
    ]);
    verifyBusy(rejected);
    assert.deepEqual(fixture.calls, [inputs[admittedIndex]]);
    const listed = await remote.request(ownerRoute, owner.token);
    assert.equal(listed.body.data.pagination.total, 1);
    const active = listed.body.data.runs[0]; assert.equal(active.status, 'running');
    const detail = ownerRoute + '/' + active.id;
    assert.equal((await remote.request(otherRoute, owner.token)).body.data.pagination.total, 0);
    assert.equal((await remote.request(detail + '/cancel', stranger.token, 'POST')).status, 404);
    verifySuccess(await remote.request(strangerRoute, stranger.token, 'POST', { input: 'independent' }));
    report.checks.push('Two authenticated API processes raced distinct workflows for one owner. Exactly one run and provider call were admitted. The other owner completed independently and could not cancel the first run.');

    suspended = apis[admittedIndex]; suspended.pause();
    const cancel = await remote.request(detail + '/cancel', owner.token, 'POST');
    assert.equal(cancel.status, 200); assert.equal(cancel.body.data.run.status, 'cancel-requested');
    assert.equal(cancel.body.data.idempotent, false);
    const again = await remote.request(detail + '/cancel', owner.token, 'POST');
    assert.equal(again.body.data.idempotent, true);
    assert.equal((await remote.request(detail, owner.token, 'DELETE')).status, 409);
    verifyBusy(await remote.request(otherRoute, owner.token, 'POST', { input: 'before-release' }));
    assert.ok(!fixture.closed.has(inputs[admittedIndex]));
    assert.deepEqual(fixture.calls, [inputs[admittedIndex], 'independent']);
    suspended.resume(); suspended = undefined;

    const terminal = await pending[admittedIndex];
    assert.equal(terminal.status, 200);
    const frames = parseFrames(terminal.body);
    assert.equal(frames.at(-1).type, 'error');
    assert.equal(frames.at(-1).value.code, 'WORKFLOW_RUN_CONFLICT');
    await waitFor(() => fixture.closed.has(inputs[admittedIndex]), 'Executor did not close the upstream connection');
    const saved = (await remote.request(detail, owner.token)).body.data.run;
    assert.equal(saved.status, 'cancelled');
    assert.equal(saved.id, active.id);
    assert.equal(saved.timeline.filter(e => e.type === 'cancel_requested').length, 1);
    assert.equal(saved.timeline.filter(e => e.type === 'cancelled').length, 1);
    assert.deepEqual((await apis[admittedIndex].request(detail, owner.token)).body.data.run, saved);
    report.checks.push('With the executor suspended, remote cancellation persisted once, kept the active slot occupied and blocked deletion. Resuming the executor delivered cancellation, closed the upstream HTTP stream and recorded one terminal cancellation visible to both replicas.');

    const replacement = verifySuccess(await remote.request(otherRoute, owner.token, 'POST', { input: 'replacement' }));
    assert.deepEqual((await apis[admittedIndex].request(otherRoute + '/' + replacement.id, owner.token)).body.data.run, replacement);
    assert.deepEqual(fixture.calls, [inputs[admittedIndex], 'independent', 'replacement']);
    report.checks.push('After cancellation, the same owner ran a different workflow through the second replica and both replicas read its successful result.');
    await exerciseExpiry({ db, executor: apis[admittedIndex], peer: remote, owner, routes: [ownerRoute, otherRoute], fixture, report });
    await exerciseLegacyRecovery({ db, peer: remote, owner, stranger, fixture, report });
  } finally {
    if (suspended) suspended.resume();
    if (fixture.calls.some(input => inputs.includes(input)) && !inputs.some(input => fixture.closed.has(input))) {
      // Stop the clients so a failed acceptance does not leave provider requests active.
      await Promise.all(apis.map(api => api.stop()));
    }
    await settled;
  }
};
