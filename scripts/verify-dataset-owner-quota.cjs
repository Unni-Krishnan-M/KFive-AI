'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const backend = createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const { DatasetModel, DATASET_OWNER_RETENTION } = backend('./dist/models/Dataset');
const { DatasetService, FileDatasetStorage } = backend('./dist/services/datasetService');

async function main() {
  const root = '/fixture';
  assert.deepEqual(await fs.readdir(root), []);
  const database = 'mongodb://127.0.0.1:27017/dataset_quota_' + crypto.randomBytes(12).toString('hex');
  await mongoose.connect(database);
  try {
    const storage = new FileDatasetStorage(root);
    const service = new DatasetService(undefined, undefined, storage);
    const owner = new mongoose.Types.ObjectId();
    const buffer = Buffer.from('value\n7\n');
    const upload = (writer, identity = owner) => writer.create(String(identity), {}, {
      size: buffer.length, buffer, originalname: 'fixture.csv', mimetype: 'text/csv',
    });
    const seed = await upload(service);
    assert.equal(Object.hasOwn(seed, 'quotaSlot'), false);
    const original = await DatasetModel.collection.findOne({ _id: new mongoose.Types.ObjectId(seed.id) });
    const legacy = [];
    // Populate genuine files and unslotted metadata in this disposable database only.
    for (let i = 0; i < DATASET_OWNER_RETENTION - 2; i++) {
      const id = new mongoose.Types.ObjectId();
      const storageKey = 'originals/' + crypto.randomUUID() + '.csv';
      await storage.write(storageKey, buffer);
      const row = { ...original, _id: id, rootDatasetId: id, storageKey };
      delete row.quotaSlot;
      legacy.push(row);
    }
    await DatasetModel.collection.insertMany(legacy);
    await DatasetModel.collection.updateOne({ _id: original._id }, { $unset: { quotaSlot: 1 } });
    let peers = {};
    if (process.argv.includes('--http-peers')) {
      const { exercisePeers } = require('./dataset-quota-http-peers.cjs');
      peers = await exercisePeers({ owner, seedId: seed.id, buffer, database });
    } else {
      let writes = 0;
      let release;
      const barrier = new Promise(resolve => { release = resolve; });
      class ConcurrentStorage extends FileDatasetStorage {
        async write(key, data) {
          await super.write(key, data);
          if (++writes === 2) release();
          await barrier;
        }
      }
      const results = await Promise.allSettled([1, 2].map(() =>
        upload(new DatasetService(undefined, undefined, new ConcurrentStorage(root)))));
      assert.equal(results.filter(row => row.status === 'fulfilled').length, 1);
      const rejection = results.find(row => row.status === 'rejected').reason;
      assert.equal(rejection.code, 'DATASET_LIMIT_REACHED');
      assert.equal(rejection.statusCode, 409);
      assert.equal(await DatasetModel.countDocuments({ ownerId: owner }), 100);
      assert.equal((await fs.readdir(root + '/originals')).length, 100);
      await upload(service, new mongoose.Types.ObjectId());
      await service.delete(String(owner), seed.id);
      await upload(service);
    }
    const records = await DatasetModel.collection.find().toArray();
    assert.deepEqual((await fs.readdir(root + '/originals')).sort(),
      records.map(row => row.storageKey.slice('originals/'.length)).sort());
    assert.equal(await DatasetModel.countDocuments({ ownerId: owner }), 100);
    console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(), startingLegacyRecords: 99,
      concurrentWriters: 2, admitted: 1, rejectedStatus: 409, rejectedCode: 'DATASET_LIMIT_REACHED', ...peers,
      otherOwnerAdmitted: true, replacementAfterDeletion: true, ownerRecords: 100, totalFiles: records.length }, null, 2));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
