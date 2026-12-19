'use strict';
const { test } = require('node:test'), a = require('node:assert/strict');
const fs = require('node:fs'), zlib = require('node:zlib'), crypto = require('node:crypto');
const source = fs.readFileSync(require.resolve('./rollout-kind-workflow-quota.cjs'), 'utf8');
const manifest = 'sha256:' + 'a'.repeat(64), config = 'sha256:' + 'b'.repeat(64);
const indexDigest = 'sha256:' + 'c'.repeat(64);
function platformManifest(digest = manifest, architecture = 'amd64') {
  return { mediaType: 'application/vnd.oci.image.manifest.v1+json', digest, size: 1024, platform: { architecture, os: 'linux' } };
}
async function run({ restartConflict = false, drainConflict = false, dataset = false, restoreFailure = false, preflight = false, projectAdmission = false, active = false, mismatch = false, backupFailure = false, wrongImage = false, indexManifests } = {}) {
  projectAdmission ||= dataset;
  const writes = new Map(), calls = [], state = { replicas: 1, image: wrongImage ? 'unexpected' : projectAdmission ? 'kfive-ai-backend:workflow-utf8-20261211' : 'kfive-ai-backend:security-20261201' };
  const fakeProcess = { execPath: 'node', argv: ['node', 'rollout', preflight ? '--preflight' : '--apply'], exitCode: 0 };
  if (projectAdmission) fakeProcess.argv.push(dataset ? '--dataset-recovery' : '--project-admission');
  const target = dataset ? 'dataset-recovery-20261217' : projectAdmission ? 'workflow-project-admission-20261216' : 'workflow-quota-20261211';
  const backup = zlib.gzipSync(crypto.randomBytes(1024));
  function exec(command, args) {
    calls.push([command, ...args]);
    if (command === 'node' && args[0].endsWith('verify-workflow-backup-restore.cjs')) {
      if (restoreFailure) throw Error('injected restore failure');
      return JSON.stringify({ status: 'PASS', archive: { sha256: crypto.createHash('sha256').update(backup).digest('hex') } });
    }
    if (command === 'docker') {
      if (args[0] === 'image') return JSON.stringify([{ Descriptor: { digest: manifest } }]);
      if (args.includes('list')) return `REF TYPE DIGEST\ndocker.io/library/kfive-ai-backend:${target} manifest ${manifest}`;
      if (args.includes('content') && args.at(-1) === manifest) return JSON.stringify({ config: { digest: config } });
      if (args.includes('content') && args.at(-1) === indexDigest && indexManifests) {
        return JSON.stringify({ schemaVersion: 2, mediaType: 'application/vnd.oci.image.index.v1+json', manifests: indexManifests });
      }
    }
    const k = args.slice(4);
    if (k[0] === 'get') {
      if (k[1] === 'deployment') return JSON.stringify({ metadata: { uid: 'backend-uid', generation: 1, resourceVersion: '42' }, spec: { replicas: state.replicas, strategy: { type: 'Recreate' }, template: { spec: { containers: [{ image: state.image }] } } }, status: { readyReplicas: state.replicas, updatedReplicas: state.replicas, observedGeneration: 1 } });
      if (k[1] === 'hpa') return JSON.stringify({ items: [] });
      if (k[1] === 'pvc,secrets') return JSON.stringify({ items: [{ kind: 'Secret', metadata: { name: 'secret', uid: 'preserved' } }] });
      if (k[1] === 'pods') {
        const imageID = indexManifests ? `docker.io/library/import-2026-12-11@${indexDigest}` : config;
        return JSON.stringify({ items: state.replicas ? [{ metadata: {}, status: { containerStatuses: [{ imageID }] } }] : [] });
      }
    }
    if (k[0] === 'rollout' && k[1] === 'status') return '';
    if (k[0] === 'scale') {
      if (drainConflict && k.includes('--replicas=0') && k.includes('--current-replicas=1') && k.includes('--resource-version=42')) {
        throw Error('Deployment changed after preflight');
      }
      state.replicas = Number(k[2].split('=')[1]); return ''; }
    if (k[0] === 'patch') {
      const patch = JSON.parse(k.at(-1));
      const values = { '/metadata/uid': 'backend-uid', '/metadata/generation': restartConflict ? 3 : 2,
        '/spec/replicas': state.replicas, '/spec/template/spec/containers/0/name': 'backend',
        '/spec/template/spec/containers/0/image': state.image };
      for (const op of patch) {
        if (op.op === 'test') a.equal(values[op.path], op.value);
        else values[op.path] = op.value;
      }
      state.image = values['/spec/template/spec/containers/0/image'];
      state.replicas = values['/spec/replicas'];
      return '';
    }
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
  return { state, calls, report: JSON.parse(writes.get(dataset ? `output/verification/dataset-recovery-rollout-20261217${preflight ? '-preflight' : ''}.json` : projectAdmission ? `output/verification/workflow-project-admission-rollout-20261216${preflight ? '-preflight' : ''}.json` : 'output/verification/workflow-quota-rollout-20261211.json')), exitCode: fakeProcess.exitCode };
}
test('valid rollout drains before backup/migration and restores exactly one verified new replica', async () => {
  const r = await run(); a.equal(r.report.status, 'PASS'); a.equal(r.exitCode, 0); a.equal(r.state.replicas, 1);
  const commands = r.calls.map(args => args.join(' '));
  const drain = commands.findIndex(c => c.includes('scale deployment/backend --replicas=0'));
  const backup = commands.findIndex(c => c.includes('mongodump'));
  const migration = commands.findIndex(c => c.includes('const results=[]'));
  const update = commands.findIndex(c => c.includes('patch deployment/backend'));
  a.ok(drain >= 0 && drain < backup && backup < migration && migration < update);
  a.equal(r.report.backup.restoreTested, false);
});
test('rollout verifies an OCI index reported by kind against the built linux/amd64 manifest', async () => {
  const r = await run({ indexManifests: [platformManifest()] });
  a.ok(r.calls.some(args => args.includes('content') && args.at(-1) === indexDigest));
  a.equal(r.report.status, 'PASS');
  a.equal(r.exitCode, 0);
});
test('rollout rejects a runtime index with the wrong child, architecture or more than one platform', async () => {
  for (const [manifests, expectedError] of [
    [[platformManifest(config)], /built manifest/],
    [[platformManifest(manifest, 'arm64')], /arm64/],
    [[platformManifest(), platformManifest(config, 'arm64')], /one platform/],
  ]) {
    const r = await run({ indexManifests: manifests });
    a.equal(r.report.status, 'FAIL');
    a.equal(r.exitCode, 1);
    a.match(r.report.error, expectedError);
  }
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
  a.equal(r.calls.some(args => args.includes('patch')), false);
});

test('project admission rollout includes active-owner migration before replacing the writer', async () => {
  const result = await run({ projectAdmission: true });
  a.equal(result.report.status, 'PASS');
  const migrate = result.calls.findIndex(args => args.at(-1).includes('workflow_run_active_owner_unique_v1'));
  const replace = result.calls.findIndex(args => args.includes('patch') && args.at(-1).includes('"value":"kfive-ai-backend:workflow-project-admission-20261216"'));
  a.ok(migrate >= 0 && replace > migrate);
});

test('preflight checks the imported image without scaling, migrating or backing up', async () => {
  const r = await run({ projectAdmission: true, preflight: true });
  a.equal(r.report.status, 'PASS');
  a.equal(r.state.image, 'kfive-ai-backend:workflow-utf8-20261211');
  a.equal(r.state.replicas, 1);
  a.ok(r.calls.every(args => !args.includes('scale') && !args.includes('patch') && !args.includes('mongodump') && !args.at(-1).includes('const results=[]')));
});

test('project admission refuses migration when its own archive fails the restore drill', async () => {
  const result = await run({ projectAdmission: true, restoreFailure: true });
  a.equal(result.report.status, 'FAIL');
  a.equal(result.report.backup.restoreTested, false);
  a.equal(result.report.previousBackendRestored, true);
  a.equal(result.state.replicas, 1);
  a.ok(result.calls.every(args => !args.at(-1).includes('const results=[]') && !args.includes('patch')));
});

test('combined rollout restores its own archive and applies both feature migrations before image replacement', async () => {
  const r = await run({ dataset: true });
  a.equal(r.report.status, 'PASS');
  const restore = r.calls.findIndex(args => args.includes('--allow-live-test') && args.includes('--dataset-recovery'));
  const migrate = r.calls.findIndex(args => args.at(-1).includes('dataset_owner_quota_slot')
    && args.at(-1).includes('workflow_run_active_owner_unique_v1'));
  const replace = r.calls.findIndex(args => args.includes('patch') && args.at(-1).includes('"value":"kfive-ai-backend:dataset-recovery-20261217"'));
  a.ok(restore >= 0 && migrate > restore && replace > migrate);
});

test('a changed deployment rejects the drain before any backup or index migration', async () => {
  const result = await run({ dataset: true, drainConflict: true });
  a.equal(result.report.status, 'FAIL');
  a.match(result.report.error, /changed after preflight/);
  a.equal(result.state.replicas, 1);
  a.equal(result.report.backendWasStopped, false);
  a.ok(result.calls.every(args => !args.includes('patch') && !args.includes('--replicas=1')
    && !args.some(arg => arg.includes('mongodump') || arg.includes('const results=[]'))));
});

test('a concurrent spec change after migration prevents both image replacement and restart', async () => {
  const result = await run({ dataset: true, restartConflict: true });
  a.equal(result.report.status, 'FAIL');
  a.equal(result.report.backup.restoreTested, true);
  a.equal(result.state.image, 'kfive-ai-backend:workflow-utf8-20261211');
  a.equal(result.state.replicas, 0);
  a.ok(result.calls.some(args => args.includes('patch')));
});
