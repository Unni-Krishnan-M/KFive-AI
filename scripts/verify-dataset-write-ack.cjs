'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const backend = createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const { DatasetModel } = backend('./dist/models/Dataset');
const { DatasetService, FileDatasetStorage } = backend('./dist/services/datasetService');

async function main() {
  const root = '/fixture';
  assert.deepEqual(await fs.readdir(root), []);
  await mongoose.connect('mongodb://127.0.0.1:27017/dataset_ack_' + crypto.randomBytes(12).toString('hex'));
  try {
    await DatasetModel.init();
    const service = new DatasetService(undefined, undefined, new FileDatasetStorage(root));
    const owner = String(new mongoose.Types.ObjectId());
    const bytes = Buffer.from('[{"name":" test "}]');
    const upload = () => service.create(owner, {}, {
      buffer: bytes, size: bytes.length, originalname: 'data.json', mimetype: 'application/json',
    });
    const collection = DatasetModel.collection;
    const insert = collection.insertOne.bind(collection);
    let calls = 0;
    // Throw at the driver boundary after a real Mongo insert has completed.
    collection.insertOne = async (...args) => {
      calls++;
      await insert(...args);
      throw new Error('fixture: write acknowledgement unavailable');
    };
    const original = await upload();
    assert.deepEqual((await service.download(owner, original.id)).buffer, bytes);
    const derived = await service.derive(owner, original.id, { transform: { trimStrings: true } });
    assert.deepEqual(JSON.parse((await service.download(owner, derived.id)).buffer), [{ name: 'test' }]);
    assert.equal(calls, 2);
    assert.equal(await collection.countDocuments(), 2);

    // Deliver a delayed insert only after reconciliation has observed it missing.
    let delayed;
    collection.insertOne = async doc => {
      assert.equal(delayed, undefined);
      delayed = doc;
      throw new Error('fixture: delivery outcome unknown');
    };
    await assert.rejects(upload(), { statusCode: 503, code: 'DATASET_STORAGE_UNAVAILABLE' });
    assert.equal(await collection.countDocuments(), 2);
    assert.deepEqual(await fs.readFile(root + '/' + delayed.storageKey), bytes);
    await insert(delayed);
    assert.deepEqual((await service.download(owner, String(delayed._id))).buffer, bytes);
    assert.equal(await collection.countDocuments(), 3);
    console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(),
      fault: 'injected at Mongoose collection.insertOne boundary', acknowledgedByReadback: 2,
      delayedInsertStatus: 503, delayedInsertDownloadMatched: true, retainedRecords: 3 }, null, 2));
  } finally { await mongoose.disconnect(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
