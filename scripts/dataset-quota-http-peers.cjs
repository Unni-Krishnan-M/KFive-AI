'use strict';

const assert = require('node:assert/strict');
const { fork } = require('node:child_process');
const { once } = require('node:events');
const { randomBytes } = require('node:crypto');
const { createRequire } = require('node:module');
const backend = createRequire('/app/backend/package.json');
const mongoose = backend('mongoose');
const jwt = backend('jsonwebtoken');
const { DatasetModel } = backend('./dist/models/Dataset');

async function serve() {
  await mongoose.connect(process.env.FIXTURE_MONGO_URL);
  await DatasetModel.init();
  if (process.env.FIXTURE_BARRIER === '1') {
    // Pause each first insert after slot selection, then let both real Mongo writes race.
    const create = DatasetModel.create.bind(DatasetModel);
    DatasetModel.create = async function (data) {
      DatasetModel.create = create;
      const release = once(process, 'message');
      process.send({ slot: data.quotaSlot });
      await release;
      return create(data);
    };
  }
  const { authenticateToken } = backend('./dist/middleware/auth');
  const { createDatasetsRouter } = backend('./dist/routes/datasets');
  const { DatasetService, FileDatasetStorage } = backend('./dist/services/datasetService');
  const app = backend('express')();
  app.use('/datasets', authenticateToken, createDatasetsRouter(
    new DatasetService(undefined, undefined, new FileDatasetStorage('/fixture'))));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  process.send({ port: server.address().port });
}

async function exercisePeers({ owner, seedId, buffer, database }) {
  const secret = randomBytes(48).toString('hex');
  const children = [];
  async function start(barrier) {
    const child = fork(__filename, ['serve'], { env: { ...process.env, JWT_SECRET: secret,
      FIXTURE_MONGO_URL: database, FIXTURE_BARRIER: barrier ? '1' : '0' } });
    children.push(child);
    const [ready] = await once(child, 'message', { signal: AbortSignal.timeout(15000) });
    assert.ok(ready.port);
    return { child, url: 'http://127.0.0.1:' + ready.port + '/datasets' };
  }
  function headers(identity) {
    return { authorization: 'Bearer ' + jwt.sign({ userId: String(identity), type: 'access',
      email: 'fixture@example.test', role: 'user' }, secret, {
      algorithm: 'HS256', issuer: 'kfive-ai', audience: 'kfive-web', expiresIn: '2m' }) };
  }
  async function request(peer, identity = owner, method = 'POST', suffix = '') {
    const body = new FormData();
    body.append('dataset', new Blob([buffer], { type: 'text/csv' }), 'fixture.csv');
    return fetch(peer.url + suffix, { headers: headers(identity), method,
      body: method === 'POST' ? body : undefined, signal: AbortSignal.timeout(20000) });
  }
  async function stop(child) {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  }
  try {
    const peers = await Promise.all([start(true), start(true)]);
    const arrivals = peers.map(peer => once(peer.child, 'message', { signal: AbortSignal.timeout(10000) }));
    const responses = Promise.all(peers.map(peer => request(peer)));
    responses.catch(() => {});
    for (const [arrival] of await Promise.all(arrivals)) assert.equal(arrival.slot, 99);
    for (const peer of peers) peer.child.send('release');
    const results = await responses;
    assert.deepEqual(results.map(row => row.status).sort(), [201, 409]);
    const winner = results.findIndex(row => row.status === 201);
    const loser = 1 - winner;
    const record = (await results[winner].json()).data.dataset;
    assert.equal(Object.hasOwn(record, 'quotaSlot'), false);
    assert.equal((await results[loser].json()).error.code, 'DATASET_LIMIT_REACHED');
    assert.equal(await DatasetModel.countDocuments({ ownerId: owner }), 100);
    await stop(peers[winner].child);
    const restarted = await start(false);
    const download = await request(restarted, owner, 'GET', '/' + record.id + '/download');
    assert.equal(download.status, 200);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), buffer);
    assert.equal((await request(restarted)).status, 409);
    assert.equal((await request(restarted, new mongoose.Types.ObjectId())).status, 201);
    assert.equal((await request(peers[loser], owner, 'DELETE', '/' + seedId)).status, 200);
    assert.equal((await request(restarted)).status, 201);
    return { competingSlot: 99, raceStatuses: [201, 409], restartedDownloadVerified: true };
  } finally { await Promise.all(children.map(stop)); }
}

if (require.main === module) serve().catch(error => { console.error(error); process.exit(1); });
module.exports = { exercisePeers };
