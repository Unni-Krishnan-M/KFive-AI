'use strict';

// Run inside the disposable backend container sharing an isolated Redis network namespace.
const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { setTimeout: delay } = require('node:timers/promises');
const backend = require('node:module').createRequire('/app/backend/package.json');
const { NOTEBOOK_WORKER_LEASE_KEY: lease, NOTEBOOK_WORKER_HEARTBEAT_KEY: heartbeat } = backend('./dist/services/notebookQueue');
const redisUrl = 'redis://127.0.0.1:6379';

async function runWorker() {
  const { startNotebookWorker } = backend('./dist/workers/notebookWorker');
  const { connectRedis, disconnectRedis } = backend('./dist/config/redis');
  const connection = await connectRedis();
  if (process.env.FIXTURE_HOLD_READINESS === 'yes') {
    const evaluate = connection.eval.bind(connection);
    connection.eval = async (script, ...args) => {
      if (script.includes('psetex')) {
        const release = once(process, 'message', { signal: AbortSignal.timeout(20000) });
        process.send('publishing');
        await release;
      }
      return evaluate(script, ...args);
    };
  }
  const identities = { runtimeImageId: 'a'.repeat(64), verifierImageId: 'b'.repeat(64) };
  const engine = {
    reapOwnedContainers: async () => 0, verifyHostSecurity: async () => {},
    imageIdentities: async () => identities, execute: async () => ({ status: 'succeeded', ...identities }),
  };
  try {
    const handle = await startNotebookWorker(engine, async error => {
      await disconnectRedis();
      process.send(error.message, () => process.exit(0));
    });
    process.on('message', async () => {
      await handle.close();
      await disconnectRedis();
      process.exit(0);
    });
    process.send('ready');
  } catch (error) {
    await disconnectRedis();
    process.send(error.message, () => process.exit(0));
  }
}

async function main() {
  const redis = backend('redis').createClient({ url: redisUrl });
  await redis.connect();
  const children = [];
  const timeout = () => ({ signal: AbortSignal.timeout(20000) });
  async function start(expected, holdReadiness = false) {
    const child = fork(__filename, ['worker'], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
      env: { ...process.env, FIXTURE_HOLD_READINESS: holdReadiness ? 'yes' : 'no', NODE_ENV: 'test', KFIVE_PROCESS: 'notebook-worker', REDIS_URL: redisUrl,
        QUEUE_REDIS_URL: redisUrl, MONGODB_URL: 'mongodb://127.0.0.1:1/unused', OLLAMA_BASE_URL: 'http://127.0.0.1:1' } });
    children.push(child);
    const [message] = await once(child, 'message', timeout());
    assert.match(message, expected);
    return child;
  }
  try {
    assert.equal(await redis.dbSize(), 0, 'Requires a fresh disposable Redis');
    const { Queue } = backend('bullmq');
    const { NOTEBOOK_QUEUE_NAME } = backend('./dist/services/notebookQueue');
    const queue = new Queue(NOTEBOOK_QUEUE_NAME, { connection: { host: '127.0.0.1', port: 6379 } });
    try {
      const pending = await queue.add('readiness-probe', {});
      const starting = await start(/^publishing$/, true);
      assert.equal(await pending.getState(), 'waiting');
      // A successor token now owns this disposable lease before the startup heartbeat arrives.
      await redis.set(lease, 'fixture-successor', { PX: 15000 });
      const failure = once(starting, 'message', timeout());
      starting.send('continue');
      assert.match((await failure)[0], /cannot publish readiness without its lease/);
      assert.equal(await pending.getState(), 'waiting');
      assert.equal(await redis.get(lease), 'fixture-successor');
      assert.equal(await redis.exists(heartbeat), 0);
      await pending.remove();
      await redis.del(lease);
    } finally { await queue.close(); }
    const first = await start(/^ready$/);
    await start(/Another notebook worker owns/);
    const previousOwner = JSON.parse(await redis.get(heartbeat)).workerId;
    first.kill('SIGSTOP');
    const deadline = Date.now() + 20000;
    while (await redis.exists(lease)) {
      assert.ok(Date.now() < deadline, 'Lease did not expire');
      await delay(100);
    }
    const second = await start(/^ready$/);
    const token = await redis.get(lease);
    const owner = JSON.parse(await redis.get(heartbeat)).workerId;
    assert.ok(token && owner !== previousOwner);
    const loss = once(first, 'message', timeout());
    first.kill('SIGCONT');
    assert.match((await loss)[0], /lost its global execution lease/);
    assert.equal(await redis.get(lease), token);
    assert.equal(JSON.parse(await redis.get(heartbeat)).workerId, owner);
    const exited = once(second, 'exit', timeout());
    second.send('close');
    assert.equal((await exited)[0], 0);
    assert.equal(await redis.exists([lease, heartbeat]), 0);
    console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(),
      healthyLeaseExcludedPeer: true, expiredLeaseTakenOver: true, resumedWorkerExited: true,
      successorLeaseAndHeartbeatPreserved: true, gracefulCloseRemovedBothKeys: true,
      engine: 'controlled successful canary', startupProbeStayedQueued: true, executedQueueJobs: 0 }, null, 2));
  } finally {
    for (const child of children) if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await redis.quit();
  }
}
(process.argv[2] === 'worker' ? runWorker() : main()).catch(error => { console.error(error); process.exit(1); });
