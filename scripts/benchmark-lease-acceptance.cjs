'use strict';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { createClient } = require('redis');

async function verify({ env, report, until, fixture }) {
  // Production modules read config at import time. This process is a disposable
  // verifier and receives only its isolated fixture configuration.
  Object.assign(process.env, env);
  const { BenchmarkResourceLease } = require('../backend/dist/services/benchmarkResourceLease');
  const { BenchmarkExecutor } = require('../backend/dist/services/benchmarkExecutor');
  const { BenchmarkRunModel } = require('../backend/dist/models/BenchmarkRun');
  const { BENCHMARK_RESOURCE_LEASE_KEY: key } = require('../backend/dist/services/benchmarkQueue');
  const redis = createClient({ url: env.REDIS_URL }); redis.on('error', () => undefined);
  const handles = []; const pending = []; const gates = [];
  const ownerId = new mongoose.Types.ObjectId(); const ids = [];
  const check = message => { report.checks.push(message); console.log(`PASS: ${message}`); };
  const gate = () => {
    let resolve; const promise = new Promise(r => { resolve = r; }); gates.push(resolve);
    return { promise, resolve };
  };
  const createRun = async (model = 'lease-fixture') => {
    const id = new mongoose.Types.ObjectId(); ids.push(id);
    return BenchmarkRunModel.create({ _id: id, ownerId, jobId: `benchmark-${id}`, provider: 'ollama',
      suite: { id: 'chat-core-v1', version: 1, promptCount: 3, repetitions: 2, totalCalls: 6 }, model: { requested: { id: model } } });
  };
  const gpu = async () => ({ available: false, reason: 'no-nvidia-gpu', message: 'fixture', sampledAt: new Date().toISOString(), gpus: [] });
  const calls = [];
  const provider = { id: 'ollama', capabilities: { chat: true, streaming: true }, chatStream: async (request, emit) => {
    calls.push(request.messages[0].content);
    emit({ type: 'delta', content: 'fixture result', provider: 'ollama', model: 'lease-fixture' });
    emit({ type: 'done', finishReason: 'stop', provider: 'ollama', model: 'lease-fixture' });
  } };
  try {
    await mongoose.connect(env.MONGODB_URL); await BenchmarkRunModel.init(); await redis.connect();
    const renewalReply = gate(); let renewApplied = false;
    const stalledRedis = { incr: k => redis.incr(k), set: (...args) => redis.set(...args), eval: async (script, options) => {
      const result = await redis.eval(script, options);
      if (script.includes('PEXPIRE')) { renewApplied = true; await renewalReply.promise; }
      return result;
    } };
    const first = await new BenchmarkResourceLease(stalledRedis).tryAcquire('old'); handles.push(first); assert.ok(first);
    const run = await createRun();
    const paused = gate(); let checkpointed = false;
    const executor = new BenchmarkExecutor(() => provider, gpu);
    const checkpoint = executor.checkpoint.bind(executor);
    executor.checkpoint = async (...args) => {
      const result = await checkpoint(...args); assert.ok(result); checkpointed = true;
      await paused.promise; return result;
    };
    const oldExecution = executor.execute(String(run._id), first, new AbortController().signal); pending.push(oldExecution);
    await until(() => checkpointed, 'actual first checkpoint');
    assert.equal(calls.length, 1);
    console.log('Waiting for the unchanged 30-second local lease deadline and natural Redis expiry...');
    await until(() => first.signal.aborted, 'stalled renewal local expiry', 35_000);
    assert.ok(renewApplied); await first.lost;
    renewalReply.resolve();
    assert.ok(first.signal.aborted, 'late successful renewal reply cannot revive ownership');
    await until(async () => await redis.get(key) === null, 'natural Redis lease expiry after held renewal', 20_000);
    const second = await new BenchmarkResourceLease(redis).tryAcquire('replacement'); handles.push(second); assert.ok(second);
    assert.ok(second.fence > first.fence);
    await first.release(); assert.equal(await redis.get(key), second.owner, 'old release cannot delete replacement');
    check('Real Redis renewal applied but reply held: default 30-second local deadline expires, late acknowledgement cannot revive it, natural Redis expiry allows replacement, and stale release preserves replacement');

    // Pause after the replacement checkpoints one more call, leaving a real
    // resumable run with a newer fence and two durable results.
    const replacementPause = gate(); let replacementCheckpointed = false;
    const replacement = new BenchmarkExecutor(() => provider, gpu);
    const replacementCheckpoint = replacement.checkpoint.bind(replacement);
    replacement.checkpoint = async (...args) => {
      const result = await replacementCheckpoint(...args);
      if (!replacementCheckpointed) { replacementCheckpointed = true; await replacementPause.promise; }
      return result;
    };
    const newExecution = replacement.execute(String(run._id), second, new AbortController().signal); pending.push(newExecution);
    await until(() => replacementCheckpointed, 'replacement checkpoint');
    const before = await BenchmarkRunModel.findById(run._id).lean(); assert.equal(before.completedCalls, 2);
    // Simulate an old process unaware of expiry. Mongo must reject its stale
    // fence independently of the local AbortSignal guard.
    const unaware = { ...first, signal: new AbortController().signal };
    const stale = new BenchmarkExecutor(() => provider, gpu);
    await stale.execute(String(run._id), unaware, new AbortController().signal);
    assert.deepEqual(await BenchmarkRunModel.findById(run._id).lean(), before);
    paused.resolve(); await oldExecution;
    replacementPause.resolve(); await newExecution;
    const completed = await BenchmarkRunModel.findById(run._id).lean();
    assert.equal(completed.status, 'succeeded'); assert.equal(completed.completedCalls, 6); assert.equal(calls.length, 6);
    assert.deepEqual(completed.results.map(r => r.callIndex), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(completed.results[0], before.results[0]);
    assert.equal(completed.timeline.filter(event => event.type === 'started').length, 1);
    check('Actual Mongo checkpoint survives lease loss; replacement resumes remaining calls with exactly six total dispatches, no duplicate start event, preserved first result, and stale unaware executor cannot reclaim newer fence');
    await second.release();

    // An uncertain in-flight call is interrupted, never replayed. Check both
    // takeover paths against an older, still-unaware handle first.
    const third = await new BenchmarkResourceLease(redis).tryAcquire('uncertain'); handles.push(third);
    const uncertainRun = await createRun();
    const uncertain = new BenchmarkExecutor(() => provider, gpu);
    const claimed = await uncertain.claim(await BenchmarkRunModel.findById(uncertainRun._id).lean(), third, new Date());
    await uncertain.markCallStarted(claimed, third, 0);
    const inFlight = await BenchmarkRunModel.findById(uncertainRun._id).lean();
    await stale.execute(String(uncertainRun._id), unaware, new AbortController().signal);
    assert.deepEqual(await BenchmarkRunModel.findById(uncertainRun._id).lean(), inFlight);
    await third.release();
    const fourth = await new BenchmarkResourceLease(redis).tryAcquire('reconciler'); handles.push(fourth);
    await uncertain.execute(String(uncertainRun._id), fourth, new AbortController().signal);
    assert.equal((await BenchmarkRunModel.findById(uncertainRun._id).lean()).status, 'interrupted');
    assert.equal(calls.length, 6);
    await fourth.release();
    const cancelledRun = await createRun();
    await BenchmarkRunModel.updateOne({ _id: cancelledRun._id }, { $set: { status: 'cancel-requested', execution: { fence: fourth.fence, leaseOwner: fourth.owner } } });
    const cancelling = await BenchmarkRunModel.findById(cancelledRun._id).lean();
    await stale.execute(String(cancelledRun._id), unaware, new AbortController().signal);
    assert.deepEqual(await BenchmarkRunModel.findById(cancelledRun._id).lean(), cancelling);
    const fifth = await new BenchmarkResourceLease(redis).tryAcquire('canceller'); handles.push(fifth);
    await uncertain.execute(String(cancelledRun._id), fifth, new AbortController().signal);
    assert.equal((await BenchmarkRunModel.findById(cancelledRun._id).lean()).status, 'cancelled');
    assert.equal(calls.length, 6);
    check('Real Mongo rejects older fences for uncertain-call and cancellation takeover; newer owners interrupt without replay and complete cancellation without dispatch');
    await fifth.release();

    fixture.mode = 'hold';
    const transportLease = await new BenchmarkResourceLease(redis).tryAcquire('transport'); handles.push(transportLease); assert.ok(transportLease);
    const transportRun = await createRun(env.AI_DEFAULT_MODEL);
    const { OllamaProvider } = require('../backend/dist/services/ai/providers/ollamaProvider');
    const httpProvider = new OllamaProvider({ baseUrl: fixture.url, defaultModel: env.AI_DEFAULT_MODEL,
      timeoutMs: 180_000, maxOutputTokens: 128 });
    const transportExecutor = new BenchmarkExecutor(() => httpProvider, gpu);
    const transportExecution = transportExecutor.execute(String(transportRun._id), transportLease, new AbortController().signal);
    pending.push(transportExecution);
    await until(async () => {
      const state = await BenchmarkRunModel.findById(transportRun._id).lean();
      assert.ok(['queued', 'running'].includes(state.status), `held-stream fixture unexpectedly ${state.status}: ${state.error?.code}`);
      return fixture.active === 1;
    }, 'real provider adapter held stream');
    assert.equal(await redis.get(key), transportLease.owner);
    await redis.pExpire(key, 1); // Explicit expiry fault in this isolated Redis only.
    await until(async () => await redis.get(key) === null, 'injected Redis lease expiry');
    const takeover = await new BenchmarkResourceLease(redis).tryAcquire('transport-takeover'); handles.push(takeover); assert.ok(takeover);
    await transportExecutor.execute(String(transportRun._id), takeover, new AbortController().signal);
    const interrupted = await BenchmarkRunModel.findById(transportRun._id).lean();
    assert.equal(interrupted.status, 'interrupted');
    await until(() => transportLease.signal.aborted, 'renewal detects replacement owner', 15_000);
    await transportExecution;
    await until(() => fixture.active === 0, 'lease loss closes actual HTTP stream');
    assert.equal(fixture.calls.length, 1, 'uncertain HTTP call must not replay');
    assert.deepEqual(await BenchmarkRunModel.findById(transportRun._id).lean(), interrupted);
    await transportLease.release(); assert.equal(await redis.get(key), takeover.owner);
    check('Real Ollama HTTP adapter closes a held local fixture stream after Redis ownership loss; replacement interrupts uncertain call, old execution cannot overwrite it, and exactly one provider request is observed');
  } finally {
    gates.forEach(resolve => resolve());
    await Promise.allSettled(handles.filter(Boolean).map(handle => handle.release()));
    await Promise.allSettled(pending);
    if (mongoose.connection.readyState === 1) {
      await BenchmarkRunModel.deleteMany({ _id: { $in: ids }, ownerId });
      assert.equal(await BenchmarkRunModel.countDocuments({ _id: { $in: ids } }), 0);
      check('Exact benchmark fixture records removed');
    }
    if (redis.isOpen) await redis.quit(); await mongoose.disconnect();
  }
}
module.exports = { verify };
