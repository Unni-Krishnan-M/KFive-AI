'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const source = JSON.parse(fs.readFileSync('output/verification/workflow-quota-rollout-20261211.json', 'utf8'));
assert.equal(source.error, 'Runtime must match built image identity');
assert.equal(source.migrations.length, 2);
assert.ok(source.migrations.every(row => row.valid && row.dataChanged === false));
const k = (...args) => execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', ...args], { encoding: 'utf8', timeout: 30000 }).trim();
const d = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 30000 }).trim();
const json = (...args) => JSON.parse(k(...args, '-o', 'json'));
const protectedIds = () => json('get', 'pvc,secrets').items.map(x => ({ kind: x.kind, name: x.metadata.name, uid: x.metadata.uid })).sort((x, y) => x.name.localeCompare(y.name));
const backend = json('get', 'deployment', 'backend');
assert.equal(backend.metadata.uid, source.backendUid);
assert.equal(backend.spec.replicas, 1);
assert.equal(backend.status.readyReplicas, 1);
assert.equal(backend.spec.template.spec.containers[0].image, source.image);
const pods = json('get', 'pods', '-l', 'app.kubernetes.io/name=backend').items.filter(x => !x.metadata.deletionTimestamp);
assert.equal(pods.length, 1);
assert.equal(pods[0].status.containerStatuses[0].ready, true);
const runtimeImageId = pods[0].status.containerStatuses[0].imageID;
const runtimeDigest = runtimeImageId.match(/sha256:[a-f0-9]{64}$/)?.[0];
assert.ok(runtimeDigest);
const imported = JSON.parse(d('exec', 'kfive-control-plane', 'ctr', '--namespace=k8s.io', 'content', 'get', runtimeDigest));
assert.equal(imported.manifests.length, 1);
assert.equal(imported.manifests[0].digest, source.imageManifest);
assert.deepEqual(imported.manifests[0].platform, { architecture: 'amd64', os: 'linux' });
const manifest = JSON.parse(d('exec', 'kfive-control-plane', 'ctr', '--namespace=k8s.io', 'content', 'get', source.imageManifest));
assert.equal(manifest.config.digest, source.imageConfig);
const before = source.before.collections;
const script = `const {MongoClient}=require('mongodb'),{createHash}=require('crypto');(async()=>{const c=new MongoClient(process.env.MONGODB_URL);try{await c.connect();const db=c.db(),result={collections:{},indexes:{}};for(const name of ['workflows','workflowruns']){const col=db.collection(name);const rows=await col.find({}).sort({_id:1}).toArray();result.collections[name]={count:rows.length,digest:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};result.indexes[name]=(await col.listIndexes().toArray()).map(x=>({name:x.name,key:x.key,unique:x.unique,partialFilterExpression:x.partialFilterExpression}));}console.log(JSON.stringify(result));}finally{await c.close();}})().catch(()=>process.exit(1));`;
const database = JSON.parse(k('exec', 'deployment/backend', '--', 'node', '-e', script));
assert.deepEqual(database.collections, before);
for (const [collection, name, slot] of [
  ['workflows', 'workflow_owner_quota_slot_unique_v1', 'quotaSlot'],
  ['workflowruns', 'workflow_run_owner_quota_slot_unique_v1', 'quotaSlot'],
]) {
  const index = database.indexes[collection].find(x => x.name === name);
  assert.ok(index?.unique, `${name} missing unique constraint`);
  assert.deepEqual(index.key, { ownerId: 1, [slot]: 1 });
  assert.deepEqual(index.partialFilterExpression, { [slot]: { $type: 'number' } });
}
assert.deepEqual(protectedIds(), source.protectedBefore);
const backup = fs.readFileSync(source.backup.path);
assert.equal(require('node:crypto').createHash('sha256').update(backup).digest('hex'), source.backup.sha256);
assert.ok(require('node:zlib').gunzipSync(backup).length > 100);
const report = { status: 'PASS', observedAt: new Date().toISOString(), runtimeImageId, builtManifest: source.imageManifest,
  builtConfig: source.imageConfig, migrations: source.migrations, collections: database.collections,
  protectedIdentitiesPreserved: true, backup: { bytes: backup.length, sha256: source.backup.sha256, restoreTested: false },
  note: 'Post-rollout read-only verification after original script rejected the valid OCI index digest' };
fs.writeFileSync('output/verification/workflow-quota-rollout-postcheck-20261211.json', JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
