'use strict';
const assert = require('node:assert/strict');
const { MongoClient, ObjectId } = require('mongoose').mongo;

async function verify({ env, report, until, fixture, owner, request, stream, get, startWorker, startCheckpointWorker, stop, success }) {
  const mongo = new MongoClient(env.MONGODB_URL); let suspended;
  const check = message => { report.checks.push(message); console.log(`PASS: ${message}`); };
  const start = () => stream('/benchmarks/runs/stream', owner, { start: true, first: true });
  const read = id => mongo.db().collection('benchmarkruns').findOne({ _id: new ObjectId(id) });
  try {
    await mongo.connect(); fixture.mode = 'success';
    const first = await startCheckpointWorker(owner);
    const checkpointed = await start();
    await until(() => first.checkpoint?.runId === checkpointed.run.id, 'worker checkpoint notification');
    const before = await read(checkpointed.run.id);
    assert.equal(before.completedCalls, 1); assert.equal(before.execution.inFlightCallIndex, undefined);
    assert.equal(fixture.calls.length, 1);
    const killedAt = Date.now();
    await stop(first, 'SIGKILL');
    const second = await startWorker(owner); assert.notEqual(second.pid, first.pid);
    console.log('Waiting for natural lease/queue-lock expiry and production reconciliation after checkpoint SIGKILL...');
    await until(async () => {
      const run = await get(checkpointed.run.id, owner);
      assert.ok(['queued', 'running', 'succeeded'].includes(run.status), `checkpoint recovery unexpectedly ${run.status}`);
      return run.status === 'succeeded';
    }, 'worker checkpoint takeover through queue', 165_000);
    success(await get(checkpointed.run.id, owner));
    const recovered = await read(checkpointed.run.id);
    assert.deepEqual(recovered.results[0], before.results[0]);
    assert.ok(recovered.execution.fence > before.execution.fence);
    assert.equal(recovered.timeline.filter(event => event.type === 'started').length, 1);
    assert.equal(fixture.calls.length, 6);
    report.checkpointRecoveryMs = Date.now() - killedAt;
    check('SIGKILL after actual checkpoint commit: a separate production worker resumes via BullMQ and API reconciliation with unchanged lease/lock timings, preserves the first result, emits one start event, and dispatches exactly six total HTTP calls');
    await request(`/benchmarks/runs/${checkpointed.run.id}`, owner, 'DELETE');

    fixture.mode = 'hold';
    const uncertain = await start();
    await until(() => fixture.active === 1, 'worker held provider stream');
    const inFlight = await read(uncertain.run.id);
    assert.equal(inFlight.execution.inFlightCallIndex, 0);
    assert.equal(inFlight.completedCalls, 0);
    const pausedAt = Date.now(); second.kill('SIGSTOP'); suspended = second;
    const third = await startWorker(owner); assert.notEqual(third.pid, second.pid);
    console.log('Waiting for natural expiry and replacement while the original worker process is SIGSTOP suspended...');
    await until(async () => {
      const run = await get(uncertain.run.id, owner);
      assert.ok(['running', 'interrupted'].includes(run.status), `uncertain recovery unexpectedly ${run.status}`);
      return run.status === 'interrupted';
    }, 'separate worker interrupts uncertain run', 165_000);
    const interrupted = await read(uncertain.run.id);
    assert.ok(interrupted.execution.fence > inFlight.execution.fence, 'replacement executor must own terminalization');
    assert.equal(fixture.calls.length, 7, 'uncertain HTTP request must not replay');
    second.kill('SIGCONT'); suspended = undefined;
    await until(() => fixture.active === 0, 'resumed stale worker closes HTTP stream', 20_000);
    await stop(second);
    assert.deepEqual(await read(uncertain.run.id), interrupted, 'stale resumed process must not change terminal state');
    report.suspendedWorkerRecoveryMs = Date.now() - pausedAt;
    check('SIGSTOP during an actual HTTP call: a separate worker acquires a newer fence and interrupts without replay; SIGCONT resumes the stale process, which closes its stream and cannot overwrite the replacement terminal record');
    await request(`/benchmarks/runs/${uncertain.run.id}`, owner, 'DELETE');
    await stop(third);
    assert.equal(await mongo.db().collection('benchmarkruns').countDocuments({ _id: { $in: [checkpointed.run.id, uncertain.run.id].map(id => new ObjectId(id)) } }), 0);
    check('Both exact terminal fixture runs deleted through owner-authenticated API; worker processes stopped');
  } finally {
    // SIGTERM cannot be handled by a stopped process; always resume our exact
    // test child so outer unconditional teardown can stop it normally.
    if (suspended) suspended.kill('SIGCONT');
    await mongo.close();
  }
}
module.exports = { verify };
