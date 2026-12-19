'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const crypto = require('node:crypto');
const http = require('node:http');
const { once } = require('node:events');
const { createRequire } = require('node:module');
const backend = createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const express = backend('express');
const jwt = backend('jsonwebtoken');
const { DatasetService, FileDatasetStorage } = backend('./dist/services/datasetService');
const { DatasetModel } = backend('./dist/models/Dataset');
const { createDatasetsRouter } = backend('./dist/routes/datasets');
const { authenticateToken } = backend('./dist/middleware/auth');

async function main() {
  const root = '/fixture';
  const stat = await fs.statfs(root);
  assert.equal(stat.type, 0x01021994);
  assert.equal(stat.bsize * stat.blocks, 1048576);
  assert.deepEqual(await fs.readdir(root), []);
  const dbName = 'dataset_acceptance_' + crypto.randomBytes(12).toString('hex');
  await mongoose.connect('mongodb://127.0.0.1:27017/' + dbName);
  let server;
  const pending = [];
  try {
    await DatasetModel.init();
    const service = new DatasetService(undefined, undefined, new FileDatasetStorage(root));
    const app = express();
    app.use('/datasets', authenticateToken, createDatasetsRouter(service));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const url = 'http://127.0.0.1:' + server.address().port + '/datasets';
    process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
    const headers = () => ({ authorization: 'Bearer ' + jwt.sign({
      userId: String(new mongoose.Types.ObjectId()), email: 'fixture@example.test', role: 'user', type: 'access',
    }, process.env.JWT_SECRET, { algorithm: 'HS256', issuer: 'kfive-ai', audience: 'kfive-web', expiresIn: '5m' }) });
    const owner = headers();
    async function upload(data, identity = owner) {
      const form = new FormData();
      form.append('dataset', new Blob([data], { type: 'text/csv' }), 'fixture.csv');
      const response = await fetch(url, { method: 'POST', headers: identity, body: form });
      return { status: response.status, body: await response.json() };
    }

    const small = 'value\n7\n';
    const first = await upload(small);
    assert.equal(first.status, 201);
    const originals = root + '/originals';
    const before = await fs.readdir(originals);
    assert.equal(before.length, 1);
    const large = 'value\n' + ('a'.repeat(2048) + '\n').repeat(800);
    const failed = await upload(large);
    assert.equal(failed.status, 507);
    assert.equal(failed.body.error.code, 'DATASET_STORAGE_FULL');
    assert.equal(await DatasetModel.countDocuments(), 1);
    assert.deepEqual(await fs.readdir(originals), before);
    const download = await fetch(url + '/' + first.body.data.dataset.id + '/download', { headers: owner });
    assert.equal(download.status, 200);
    assert.equal(await download.text(), small);

    // Wait for each incomplete multipart stream to reach Express before issuing the probe.
    for (let i = 0; i < 2; i++) {
      const received = once(server, 'request');
      const req = http.request(url, { method: 'POST', headers: {
        ...headers(), 'content-type': 'multipart/form-data; boundary=fixture',
      } });
      pending.push(req);
      req.on('error', () => {});
      req.write('--fixture\r\nContent-Disposition: form-data; name="dataset"; filename="fixture.csv"\r\nContent-Type: text/csv\r\n\r\n');
      await received;
    }
    const busy = await upload(small, headers());
    assert.equal(busy.status, 429);
    assert.equal(busy.body.error.code, 'DATASET_LAB_BUSY');
    for (const req of pending) {
      const completed = once(req, 'response');
      req.end(small + '\r\n--fixture--\r\n');
      const [response] = await completed;
      response.resume();
      assert.equal(response.statusCode, 201);
    }
    assert.equal((await upload(small)).status, 201);
    assert.equal(await DatasetModel.countDocuments(), 4);
    assert.equal((await fs.readdir(originals)).length, 4);
    console.log(JSON.stringify({ status: 'PASS', finishedAt: new Date().toISOString(),
      transport: 'authenticated loopback HTTP', database: 'disposable MongoDB',
      capacityBytes: 1048576, failedUploadBytes: Buffer.byteLength(large),
      storageStatus: failed.status, storedAfterFailure: 1, partialFiles: 0,
      originalDownloadMatched: true, concurrentUploads: 2, thirdStatus: busy.status,
      thirdCode: busy.body.error.code, subsequentUploadStatus: 201, finalRecords: 4 }, null, 2));
  } finally {
    for (const req of pending) req.destroy();
    if (server) { server.closeAllConnections(); server.close(); }
    await mongoose.disconnect();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
