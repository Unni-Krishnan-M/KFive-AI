'use strict';
// Test-only launcher: run the production worker, pausing once immediately after
// a real checkpoint commit. No production feature flag or worker hook is added.
if (!process.env.KFIVE_BENCHMARK_ACCEPTANCE || !process.send) throw new Error('Isolated acceptance launcher only');
const { BenchmarkExecutor } = require('../backend/dist/services/benchmarkExecutor');
const checkpoint = BenchmarkExecutor.prototype.checkpoint;
let paused = false;
BenchmarkExecutor.prototype.checkpoint = async function (...args) {
  const result = await checkpoint.apply(this, args);
  if (result && !paused) {
    paused = true;
    process.send({ checkpoint: true, runId: String(result._id), completedCalls: result.completedCalls });
    await new Promise(resolve => process.once('message', resolve));
  }
  return result;
};
require('../backend/dist/benchmarkWorkerMain');
