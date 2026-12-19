'use strict';

// Restore the recorded pre-migration database into disposable, memory-backed MongoDB.
// Usage: node scripts/verify-workflow-backup-restore.cjs --allow-live-test
// Add --populated for a separate drill with two disposable MongoDB instances.
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash, randomUUID } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const verification = path.resolve(__dirname, '../output/verification');
const readReport = name => JSON.parse(fs.readFileSync(path.join(verification, name), 'utf8'));
const report = { status: 'RUNNING', startedAt: new Date().toISOString() };

function docker(args, input) {
  // Tool diagnostics, including errors from restore, can contain database values.
  return execFileSync('docker', args, {
    input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], timeout: 120000, maxBuffer: 2 ** 20,
  }).trim();
}

function readArchive(record) {
  const privateRoot = fs.realpathSync(path.resolve(__dirname, '../.tmp')) + path.sep;
  assert.ok(fs.realpathSync(record.path).startsWith(privateRoot));
  const fd = fs.openSync(record.path, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = fs.fstatSync(fd);
    assert.ok(stat.isFile() && stat.uid === process.getuid() && (stat.mode & 0o077) === 0);
    assert.ok(stat.size === record.bytes && stat.size > 0 && stat.size <= 128 * 1024 * 1024);
    const bytes = fs.readFileSync(fd);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), record.sha256);
    return bytes;
  } finally { fs.closeSync(fd); }
}

// Only aggregate inventory and the two Workflow collection fingerprints leave the container.
const dataset = process.argv[3] === '--dataset-recovery';
const collections = ['workflows', 'workflowruns', ...(dataset ? ['datasets'] : [])];
const inspectRestoredDatabase = `
    const restored = db.getSiblingDB('kfive_ai');
    const names = restored.getCollectionInfos({type:'collection'}).map(info => info.name);
    let totalDocuments = 0;
    const workflowCollections = {};
    for (const name of names) {
      const collection = restored.getCollection(name);
      const validation = restored.runCommand({validate: name, full: true});
      if (!validation.ok || !validation.valid) throw Error('Invalid restored collection');
      totalDocuments += collection.countDocuments({});
      if (${JSON.stringify(collections)}.includes(name)) {
        const rows = collection.find({}).sort({_id: 1}).toArray();
        workflowCollections[name] = { count: rows.length,
          digest: require('crypto').createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
          indexes: collection.getIndexes() };
      }
    }
    print(JSON.stringify({ validatedCollections: names.length, totalDocuments, workflowCollections }));
  `;

// Run each tool in the original container process tree. Some hosts reject a
// second Docker exec AppArmor transition even while the database is healthy.
const restoreInContainer = `
  mongod --bind_ip 127.0.0.1 --wiredTigerCacheSizeGB 0.25 --fork --logpath /tmp/mongod.log </dev/null >/dev/null || exit 20
  mongorestore --host 127.0.0.1 --archive --gzip --nsInclude 'kfive_ai.*' --stopOnError --quiet || exit 21
  mongosh --quiet --norc --host 127.0.0.1 --eval "$1" || exit 22
`;

function runDisposableMongo(imageId, command, args, input) {
  const label = 'kfive.workflow-restore';
  const nonce = randomUUID();
  const name = `kfive-workflow-restore-${nonce}`;
  let container;
  try {
    container = docker(['create', '-i', '--pull', 'never', '--name', name, '--label', `${label}=${nonce}`,
      '--network', 'none', '--log-driver', 'none', '--read-only', '--cap-drop', 'ALL',
      '--security-opt', 'no-new-privileges:true', '--user', '999:999', '--memory', '1024m',
      '--memory-swap', '1024m', '--pids-limit', '128', '--cpus', '1', '--env', 'MONGOSH_DISABLE_TELEMETRY=1',
      '--tmpfs', '/data/db:rw,noexec,nosuid,nodev,size=512m,uid=999,gid=999,mode=0700',
      '--tmpfs', '/data/configdb:rw,noexec,nosuid,nodev,size=32m,uid=999,gid=999,mode=0700',
      '--tmpfs', '/tmp:rw,noexec,nosuid,nodev,size=32m,uid=999,gid=999,mode=0700',
      '--entrypoint', '/bin/sh', imageId, '-c', command, 'restore', ...args]);
    assert.match(container, /^[a-f0-9]{64}$/);
    const [created] = JSON.parse(docker(['inspect', container]));
    assert.equal(created.HostConfig.NetworkMode, 'none');
    assert.equal(created.HostConfig.ReadonlyRootfs, true);
    assert.deepEqual(Object.keys(created.HostConfig.Tmpfs).sort(), ['/data/configdb', '/data/db', '/tmp']);
    assert.ok(created.Mounts.every(mount => mount.Type === 'tmpfs'));
    return docker(['start', '--attach', '--interactive', container], input);
  } finally {
    if (container) {
      assert.equal(docker(['inspect', '--format', `{{index .Config.Labels "${label}"}}`, container]), nonce);
      docker(['rm', '-f', '-v', container]);
      assert.equal(docker(['ps', '-aq', '--filter', `label=${label}=${nonce}`]), '');
    }
  }
}

async function run() {
  const args = process.argv.slice(2);
  const populated = args[1] === '--populated';
  const projectAdmission = dataset || args[1] === '--project-admission';
  assert.deepEqual(args, ['--allow-live-test', ...(populated || projectAdmission ? [args[1]] : [])]);
  const imageId = docker(['image', 'inspect', 'mongo:7.0', '--format', '{{.Id}}']);
  report.image = imageId;
  if (populated) {
    await require('./workflow-populated-backup.cjs').verifyPopulatedWorkflowBackup(report, (command, params, input) =>
      runDisposableMongo(imageId, command, params, input));
    return;
  }
  const rollout = readReport(dataset ? 'dataset-recovery-rollout-20261217.json' : projectAdmission ? 'workflow-project-admission-rollout-20261216.json' : 'workflow-quota-rollout-20261211.json');
  const expectedIndexes = projectAdmission ? rollout.drained.indexes : undefined;
  const preflight = projectAdmission ? undefined : readReport('workflow-rollout-preflight-20261211.json');
  const bytes = readArchive(rollout.backup);
  report.archive = { sha256: rollout.backup.sha256, bytes: bytes.length };
  try {
    report.stage = 'restore in disposable MongoDB';
    let inventory;
    try {
      inventory = runDisposableMongo(imageId, restoreInContainer, [inspectRestoredDatabase], bytes);
    } catch (error) {
      const stages = { 20: 'start mongod', 21: 'mongorestore', 22: 'validate restored data' };
      report.stage = stages[error.status] ?? report.stage;
      throw error;
    }
    report.containerRemoved = true;
    report.stage = 'compare restored inventory';
    const restored = JSON.parse(inventory);
    assert.ok(restored.validatedCollections >= 2);
    const workflow = {};
    for (const name of collections) {
      const { count, digest, indexes } = restored.workflowCollections[name];
      assert.deepEqual({ count, digest }, rollout.drained.collections[name]);
      const byName = (a, b) => a.name.localeCompare(b.name);
      assert.deepEqual(indexes.sort(byName), (projectAdmission ? expectedIndexes[name] : preflight.datastore.collections[name].indexes).sort(byName));
      workflow[name] = { count, digestMatched: true, indexesMatched: indexes.length };
    }
    report.restored = { validatedCollections: restored.validatedCollections, totalDocuments: restored.totalDocuments, workflow };
    report.database = 'kfive_ai';
  } finally {
    bytes.fill(0);
  }
}

run().then(() => { report.status = 'PASS'; delete report.stage; }).catch(error => {
  report.status = 'FAIL'; process.exitCode = 1;
  if (process.argv.includes('--populated')) {
    const stages = { 20: 'start mongod', 21: 'mongorestore', 22: 'verify restored data and indexes',
      23: 'seed and validate source', 24: 'mongodump', 25: 'read archive', 26: 'verify empty target' };
    if (stages[error.status]) report.stage = stages[error.status];
    // This mode processes synthetic fixtures only. Exclude command arguments and archive bytes.
    const diagnostic = error.stderr?.toString().trim() || (error.status === undefined ? error.message : '');
    if (diagnostic) report.error = diagnostic.slice(0, 700);
  }
}).finally(() => {
  report.finishedAt = new Date().toISOString();
  const filename = dataset ? 'dataset-recovery-restore-20261217.json' : process.argv.includes('--populated') ? 'workflow-populated-backup-restore.json' : process.argv.includes('--project-admission') ? 'workflow-project-admission-restore-20261216.json' : 'workflow-backup-restore-20261211.json';
  fs.writeFileSync(path.join(verification, filename), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
});
