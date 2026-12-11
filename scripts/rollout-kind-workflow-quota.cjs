'use strict';
// One-off, guarded rollout for the reviewed local-kind backend image.
const a = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process'), { createHash } = require('node:crypto');
a.deepEqual(process.argv.slice(2), ['--apply']);
const image = 'kfive-ai-backend:workflow-quota-20261211';
const oldImage = 'kfive-ai-backend:security-20261201';
const report = { status: 'RUNNING', startedAt: new Date().toISOString(), image, checks: [] };
const file = 'output/verification/workflow-quota-rollout-20261211.json';
const save = () => fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n');
const k = (...args) => execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', ...args], { encoding: 'utf8', timeout: 60000 }).trim();
const json = (...args) => JSON.parse(k(...args, '-o', 'json'));
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60000 }).trim();
const protectedIds = () => json('get', 'pvc,secrets').items.map(x => ({ kind: x.kind, name: x.metadata.name, uid: x.metadata.uid })).sort((x, y) => x.name.localeCompare(y.name));
const readScript = `(async()=>{const {MongoClient}=require('mongodb'),{createHash}=require('crypto');const c=new MongoClient(process.env.MONGODB_URL);try{await c.connect();const db=c.db(),r={database:db.databaseName,collections:{},active:{}};for(const name of ['workflows','workflowruns']){const col=db.collection(name);if(await col.countDocuments()>100000)throw Error('bound');const rows=await col.find({}).sort({_id:1}).toArray();r.collections[name]={count:rows.length,digest:createHash('sha256').update(JSON.stringify(rows)).digest('hex')};}for(const name of ['workflowruns','agentruns','benchmarkruns','notebookruns','coderuns'])r.active[name]=await db.collection(name).countDocuments({status:{$in:['queued','running','cancel-requested']}});r.active.ragsources=await db.collection('ragsources').countDocuments({status:{$in:['queued','indexing']}});console.log(JSON.stringify(r));}finally{await c.close();}})().catch(()=>process.exit(1));`;
const snapshot = deployment => JSON.parse(k('exec', `deployment/${deployment}`, '--', 'node', '-e', readScript));
const noActive = snapshot => { for (const count of Object.values(snapshot.active)) a.equal(count, 0, 'Refuse rollout with active work'); };
(async () => {
  let stopped = false;
  try {
    const deployment = json('get', 'deployment', 'backend');
    a.equal(deployment.spec.replicas, 1); a.equal(deployment.status.readyReplicas, 1);
    a.equal(deployment.spec.strategy.type, 'Recreate');
    a.equal(deployment.spec.template.spec.containers[0].image, oldImage);
    a.equal(json('get', 'hpa').items.length, 0, 'Refuse competing autoscaler');
    const backends = json('get', 'pods', '-l', 'app.kubernetes.io/name=backend').items;
    a.equal(backends.length, 1); a.equal(backends[0].metadata.deletionTimestamp, undefined);
    report.backendUid = deployment.metadata.uid;
    report.protectedBefore = protectedIds(); report.before = snapshot('backend');
    a.equal(report.before.database, 'kfive_ai'); noActive(report.before);
    report.builtManifest = JSON.parse(docker('image', 'inspect', '--platform', 'linux/amd64', image))[0].Descriptor.digest;
    // Import must be complete before outage. Verify the node tag maps to the built config.
    const imageRow = docker('exec', 'kfive-control-plane', 'ctr', '--namespace=k8s.io', 'images', 'list')
      .split('\n').map(line => line.trim().split(/\s+/)).find(fields => fields[0] === `docker.io/library/${image}`);
    a.ok(imageRow && /^sha256:[a-f0-9]{64}$/.test(imageRow[2]), 'Imported image manifest missing');
    report.imageManifest = imageRow[2];
    const imported = JSON.parse(docker('exec', 'kfive-control-plane', 'ctr', '--namespace=k8s.io', 'content', 'get', imageRow[2]));
    a.equal(report.imageManifest, report.builtManifest, 'Imported tag must match built platform manifest');
    report.imageConfig = imported.config.digest;
    report.imported = imported;
    save();
    k('scale', 'deployment/backend', '--replicas=0'); stopped = true;
    const deadline = Date.now() + 60000;
    while (json('get', 'pods', '-l', 'app.kubernetes.io/name=backend').items.length) {
      if (Date.now() >= deadline) throw Error('Backend did not drain');
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    report.drained = snapshot('benchmark-worker'); noActive(report.drained);
    a.deepEqual(report.drained.collections, report.before.collections);
    const backupDir = path.resolve('.tmp/workflow-quota-rollout-20261211'); fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
    const backup = path.join(backupDir, `mongo-${Date.now()}.archive.gz`), fd = fs.openSync(backup, 'wx', 0o600);
    try {
      execFileSync('kubectl', ['--context', 'kind-kfive', '-n', 'kfive', 'exec', 'mongodb-0', '--', 'sh', '-c',
        'exec mongodump --quiet --username "$MONGO_INITDB_ROOT_USERNAME" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --db kfive_ai --archive --gzip'],
      { stdio: ['ignore', fd, 'pipe'], timeout: 60000 });
    } finally { fs.closeSync(fd); }
    const bytes = fs.readFileSync(backup); a.ok(bytes.length > 100);
    a.ok(require('node:zlib').gunzipSync(bytes).length > 100);
    report.backup = { path: backup, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), restoreTested: false };
    const migrations = ['20261210-workflow-quota-index.cjs', '20261210-workflow-run-quota-index.cjs'].map(name => fs.readFileSync(path.join(__dirname, 'migrations', name), 'utf8'));
    const migrationScript = `(async()=>{const {MongoClient}=require('mongodb');const c=new MongoClient(process.env.MONGODB_URL);try{await c.connect();const results=[];for(const source of ${JSON.stringify(migrations)}){const mod={exports:{}};new Function('require','module',source)(require,mod);const r=await mod.exports.migrate(c.db(),true);if(!r.valid)throw Error('index');results.push(r);}console.log(JSON.stringify(results));}finally{await c.close();}})().catch(()=>process.exit(1));`;
    report.migrations = JSON.parse(k('exec', 'deployment/benchmark-worker', '--', 'node', '-e', migrationScript));
    a.deepEqual(snapshot('benchmark-worker').collections, report.before.collections);
    report.checks.push('Old backend drained; private Mongo backup saved; both additive indexes valid; Workflow record hashes unchanged'); save();
    k('set', 'image', 'deployment/backend', `backend=${image}`);
    k('scale', 'deployment/backend', '--replicas=1');
    // Separate bounded observations keep the invocation interruptible.
    const readyDeadline = Date.now() + 180000;
    while (true) {
      const d = json('get', 'deployment', 'backend');
      if (d.status.observedGeneration === d.metadata.generation && d.status.readyReplicas === 1 && d.status.updatedReplicas === 1) break;
      if (Date.now() >= readyDeadline) throw Error('Backend readiness timeout');
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    const pod = json('get', 'pods', '-l', 'app.kubernetes.io/name=backend').items;
    a.equal(pod.length, 1); report.runtimeImageId = pod[0].status.containerStatuses[0].imageID;
    a.ok([report.imageConfig, report.imageManifest].some(digest => report.runtimeImageId.endsWith(digest)), 'Runtime must match built image identity');
    a.deepEqual(snapshot('backend').collections, report.before.collections);
    a.deepEqual(protectedIds(), report.protectedBefore);
    a.equal(json('get', 'deployment', 'backend').metadata.uid, report.backendUid);
    report.checks.push('New backend Ready at built config identity; Workflow hashes and PVC/Secret/Deployment identities preserved');
    report.status = 'PASS'; stopped = false;
  } catch (error) {
    report.status = 'FAIL'; report.error = error.message; report.backendWasStopped = stopped; process.exitCode = 1;
    // Never automatically resume old writers after the migration gate.
  } finally { report.finishedAt = new Date().toISOString(); save(); console.log(JSON.stringify({ status: report.status, error: report.error, checks: report.checks })); }
})();
