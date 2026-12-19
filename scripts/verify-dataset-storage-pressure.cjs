'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { DatasetService, FileDatasetStorage } = require(path.resolve('backend/dist/services/datasetService'));

async function main() {
  const root = '/fixture';
  const stat = await fs.statfs(root);
  assert.equal(stat.type, 0x01021994); // Linux tmpfs
  const capacity = stat.blocks * stat.bsize;
  assert.equal(capacity, 1024 * 1024);
  assert.deepEqual(await fs.readdir(root), []);
  const storage = new FileDatasetStorage(root);
  const records = [];
  const repository = {
    countByOwner: async () => records.length,
    create: async row => { records.push(row); return row; },
  };
  const service = new DatasetService(repository, { resolveActiveProject: async () => undefined }, storage);
  const upload = buffer => service.create('64b000000000000000000001', {}, {
    originalname: 'fixture.csv', mimetype: 'text/csv', buffer, size: buffer.length,
  });
  const small = Buffer.from('value\n7\n');
  await upload(small);
  const before = await fs.readdir(root + '/originals');
  assert.equal(before.length, 1);
  const large = Buffer.from('value\n' + ('a'.repeat(2048) + '\n').repeat(800));
  await assert.rejects(upload(large), { code: 'DATASET_STORAGE_FULL', statusCode: 507 });
  assert.equal(records.length, 1);
  assert.deepEqual(await fs.readdir(root + '/originals'), before);
  assert.deepEqual(await storage.read(records[0].storageKey), small);
  await upload(small);
  assert.equal(records.length, 2);
  assert.deepEqual(await storage.read(records[1].storageKey), small);
  console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(), capacityBytes: capacity,
    failedUploadBytes: large.length, error: 'DATASET_STORAGE_FULL', statusCode: 507, partialFiles: 0,
    previousFileMatched: true, subsequentUploadSucceeded: true, metadataRepository: 'in-memory' }, null, 2));
}
main().catch(error => { console.error(error); process.exitCode = 1; });
