'use strict';
const { test } = require('node:test'), a = require('node:assert/strict');
const fs = require('node:fs'), zlib = require('node:zlib'), crypto = require('node:crypto');
const source = fs.readFileSync(require.resolve('./rollout-kind-workflow-quota.cjs'), 'utf8');
const manifest = 'sha256:' + 'a'.repeat(64), config = 'sha256:' + 'b'.repeat(64);
async function run({ active = false, mismatch = false, backupFailure = false, wrongImage = false } = {}) {
  const writes = new Map(), calls = [], state = { replicas: 1, image: wrongImage ? 'unexpected' : 'kfive-ai-backend:security-20261201' };
  const fakeProcess = { argv: ['node', 'rollout', '--apply'], exitCode: 0 };
  const backup = zlib.gzipSync(crypto.randomBytes(1024));
  function exec(command, args) {
    calls.push([command, ...args]);
    if (command === 'docker') {
      if (args[0] === 'image') return JSON.stringify([{ Descriptor: { digest: manifest } }]);
      if (args.includes('list')) return `REF TYPE DIGEST\ndocker.io/library/kfive-ai-backend:workflow-quota-20261211 manifest ${manifest}`;
      if (args.includes('content')) return JSON.stringify({ config: { digest: config } });
    }
    const k = args.slice(4);
    if (k[0] === 'get') {
      if (k[1] === 'deployment') return JSON.stringify({ metadata: { uid: 'backend-uid', generation: 1 }, spec: { replicas: state.replicas, strategy: { type: 'Recreate' }, template: { spec: { containers: [{ image: state.image }] } } }, status: { readyReplicas: state.replicas, updatedReplicas: state.replicas, observedGeneration: 1 } });
      if (k[1] === 'hpa') return JSON.stringify({ items: [] });
      if (k[1] === 'pvc,secrets') return JSON.stringify({ items: [{ kind: 'Secret', metadata: { name: 'secret', uid: 'preserved' } }] });
      if (k[1] === 'pods') return JSON.stringify({ items: state.replicas ? [{ metadata: {}, status: { containerStatuses: [{ imageID: config }] } }] : [] });
    }
    if (k[0] === 'scale') { state.replicas = Number(k[2].split('=')[1]); return ''; }
    if (k[0] === 'set') { state.image = k[3].slice('backend='.length); return ''; }
    if (k[0] === 'exec') {
      if (k[1] === 'mongodb-0') { if (backupFailure) throw Error('injected backup failure'); return ''; }
      if (k.at(-1).includes('const results=[]')) return JSON.stringify([{ valid: true }, { valid: true }]);
      return JSON.stringify({ database: 'kfive_ai', collections: { workflows: { count: 0, digest: 'same' }, workflowruns: { count: 0, digest: 'same' } }, active: { workflowruns: active ? 1 : 0 } });
    }
    throw Error('Unexpected command: ' + JSON.stringify([command, args]));
  }
  const fakeFs = {
    writeFileSync: (file, body) => writes.set(file, body), mkdirSync() {}, openSync: () => 42, closeSync() {},
    readFileSync: (file, encoding) => String(file).endsWith('.archive.gz') ? backup : fs.readFileSync(file, encoding),
  };
  const customRequire = name => name === 'node:fs' ? fakeFs : name === 'node:child_process' ? { execFileSync: (command, args) => {
    const value = exec(command, args);
    return mismatch && command === 'docker' && args[0] === 'image' ? JSON.stringify([{ Descriptor: { digest: 'sha256:' + 'c'.repeat(64) } }]) : value;
  } } : require(name);
  await new Function('require', '__dirname', 'process', 'console', source.replace('(async () => {', 'return (async () => {'))(customRequire, __dirname, fakeProcess, { log() {} });
  return { state, calls, report: JSON.parse(writes.get('output/verification/workflow-quota-rollout-20261211.json')), exitCode: fakeProcess.exitCode };
}
test('valid rollout drains before backup/migration and restores exactly one verified new replica', async () => {
  const r = await run(); a.equal(r.report.status, 'PASS'); a.equal(r.exitCode, 0); a.equal(r.state.replicas, 1);
  const commands = r.calls.map(args => args.join(' '));
  const drain = commands.findIndex(c => c.includes('scale deployment/backend --replicas=0'));
  const backup = commands.findIndex(c => c.includes('mongodump'));
  const migration = commands.findIndex(c => c.includes('const results=[]'));
  const update = commands.findIndex(c => c.includes('set image deployment/backend'));
  a.ok(drain >= 0 && drain < backup && backup < migration && migration < update);
  a.equal(r.report.backup.restoreTested, false);
});
test('active work, unexpected current image and imported manifest mismatch prevent workload changes', async () => {
  for (const options of [{ active: true }, { wrongImage: true }, { mismatch: true }]) {
    const r = await run(options); a.equal(r.report.status, 'FAIL'); a.equal(r.state.replicas, 1);
    a.equal(r.calls.some(args => args.includes('scale')), false);
  }
});
test('backup failure after drain leaves writers stopped and never migrates or resumes the old image', async () => {
  const r = await run({ backupFailure: true }); a.equal(r.report.status, 'FAIL'); a.equal(r.state.replicas, 0);
  a.equal(r.report.backendWasStopped, true);
  a.equal(r.calls.some(args => args.some(arg => arg.includes('const results=[]'))), false);
  a.equal(r.calls.some(args => args.includes('set')), false);
});
