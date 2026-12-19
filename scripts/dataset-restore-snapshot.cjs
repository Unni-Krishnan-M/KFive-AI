'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const backend = createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const { BSON } = mongoose.mongo;
const { DatasetModel } = backend('./dist/models/Dataset');
const { DatasetService, FileDatasetStorage } = backend('./dist/services/datasetService');
const { projectService } = backend('./dist/services/projectService');
const { ProjectModel } = backend('./dist/models/Project');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

async function seedProject(service) {
  const owner = String(new mongoose.Types.ObjectId());
  const project = await projectService.create(owner, { name: 'Recovery fixture' });
  const projectId = String(project._id);
  const bytes = Buffer.from('[{"name":" café "},{"name":" café "}]');
  const parent = await service.create(owner, { projectId }, {
    size: bytes.length, buffer: bytes, originalname: 'names.json', mimetype: 'application/json',
  });
  await service.derive(owner, parent.id, { transform: { trimStrings: true, dropDuplicateRows: true } });
  await projectService.update(owner, projectId, { status: 'archived' });
}

async function verifyProject(service, project, rows) {
  const owner = String(project.ownerId);
  const id = String(project._id);
  assert.equal(project.status, 'archived');
  assert.deepEqual(project.activity.map(event => event.type), ['created', 'archived']);
  const datasets = await service.list(owner, id);
  assert.equal(datasets.length, 2);
  const parent = datasets.find(row => row.kind === 'original');
  const child = datasets.find(row => row.kind === 'derived');
  assert.equal(child.parentDatasetId, parent.id);
  assert.equal(child.rootDatasetId, parent.id);
  assert.equal(child.generation, 1);
  assert.deepEqual(JSON.parse((await service.download(owner, child.id)).buffer), [{ name: 'café' }]);
  const other = String(rows.find(row => !row.ownerId.equals(project.ownerId)).ownerId);
  await assert.rejects(service.download(other, child.id), { code: 'DATASET_NOT_FOUND' });
  await assert.rejects(service.delete(owner, child.id), { code: 'PROJECT_ARCHIVED' });
  const derive = () => service.derive(owner, child.id, { transform: { trimStrings: true } });
  await assert.rejects(derive(), { code: 'PROJECT_ARCHIVED' });
  await projectService.update(owner, id, { status: 'active' });
  await assert.rejects(service.delete(owner, parent.id), { code: 'DATASET_HAS_DERIVED_CHILDREN' });
  const next = await derive();
  assert.equal(next.rootDatasetId, parent.id);
  assert.equal(next.parentDatasetId, child.id);
  assert.equal(next.generation, 2);
}

async function main() {
  // Connect with index creation disabled so a missing restored index remains observable.
  await mongoose.connect('mongodb://127.0.0.1:27017/admin', { autoIndex: false, autoCreate: false });
  try {
    const databases = await mongoose.connection.db.admin().listDatabases();
    const matches = databases.databases.filter(db => /^dataset_quota_[a-f0-9]{24}$/.test(db.name));
    assert.equal(matches.length, 1);
    await mongoose.disconnect();
    await mongoose.connect('mongodb://127.0.0.1:27017/' + matches[0].name, { autoIndex: false, autoCreate: false });
    const collection = DatasetModel.collection;
    const indexes = (await collection.indexes()).sort((a, b) => a.name.localeCompare(b.name));
    const service = new DatasetService(undefined, undefined, new FileDatasetStorage('/fixture'));
    if (process.argv.includes('--seed-project')) await seedProject(service);
    const projects = await ProjectModel.collection.find().toArray();
    assert.equal(projects.length, 1);
    const records = await collection.find().sort({ _id: 1 }).toArray();
    assert.equal(records.length, 103);
    const files = [];
    for (const record of records) {
      const download = await service.download(String(record.ownerId), String(record._id));
      assert.equal(hash(download.buffer), record.sha256);
      files.push(record.storageKey + ':' + record.sha256);
    }
    for (const dir of ['originals', 'derived']) {
      const paths = (await fs.readdir('/fixture/' + dir)).map(name => dir + '/' + name);
      assert.deepEqual(paths.sort(), records.map(row => row.storageKey).filter(key => key.startsWith(dir + '/')).sort());
    }
    const snapshot = {
      projectHash: hash(BSON.serialize({ projects })), records: records.length, legacyRecords: records.filter(row => row.quotaSlot === undefined).length,
      indexes: indexes.length, indexHash: hash(BSON.serialize({ indexes })),
      recordHash: hash(BSON.serialize({ records })), fileHash: hash(files.sort().join('\n')),
    };
    if (process.argv.includes('--restored')) {
      const expected = JSON.parse(await fs.readFile('/tmp/source-snapshot.json', 'utf8'));
      assert.deepEqual(snapshot, expected);
      await verifyProject(service, projects[0], records);
      const full = records.find(row => row.quotaSlot === undefined);
      const occupied = records.find(row => row.quotaSlot !== undefined && row.ownerId.equals(full.ownerId));
      const probe = { ...occupied, _id: new mongoose.Types.ObjectId(), storageKey: 'originals/restore-probe.csv' };
      await assert.rejects(collection.insertOne(probe), error => error.code === 11000 &&
        error.keyPattern.ownerId === 1 && error.keyPattern.quotaSlot === 1);
      const bytes = Buffer.from('value\n9\n');
      const upload = () => service.create(String(full.ownerId), {}, {
        size: bytes.length, buffer: bytes, originalname: 'restore.csv', mimetype: 'text/csv',
      });
      await assert.rejects(upload(), { statusCode: 409, code: 'DATASET_LIMIT_REACHED' });
      await service.delete(String(full.ownerId), String(full._id));
      const created = await upload();
      assert.deepEqual((await service.download(String(full.ownerId), created.id)).buffer, bytes);
      assert.equal(await collection.countDocuments({ ownerId: full.ownerId }), 100);
      Object.assign(snapshot, { status: 'PASS', finishedAt: new Date().toISOString(), duplicateSlotRejected: true,
        fullOwnerRejected: true, replacementVerified: true, archivedProjectRecovered: true, derivedLineageVerified: true,
        crossOwnerReadRejected: true, verifiedDownloads: records.length });
    }
    console.log(JSON.stringify(snapshot, null, 2));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
