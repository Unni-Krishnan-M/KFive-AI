'use strict';

const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const https = require('node:https');

function verifyCandidateImage(backend) {
  const stage = require('../output/verification/dataset-backend-kind-stage.json');
  const fixture = require('../output/verification/dataset-kind-pod.json');
  assert.equal(fixture.image, stage.candidate);
  assert.equal(backend.image.replace(/^docker\.io\/library\//, ''), stage.candidate, 'Dataset candidate is not deployed');
  const digest = backend.imageID.split('@').pop();
  assert.ok([stage.platformManifest, stage.configDigest, fixture.runtimeImageId.split('@').pop()].includes(digest),
    'Unexpected Dataset candidate runtime digest');
}

async function verifyDataset({ owner, other, ca, request, report, candidateMode, k }) {
  const source = Buffer.from('[{"name":" café "},{"name":" café "}]');
  const boundary = randomUUID();
  const body = Buffer.concat([Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="dataset"; filename="fixture.json"\r\nContent-Type: application/json\r\n\r\n'),
    source, Buffer.from('\r\n--' + boundary + '--\r\n')]);
  function exchange(path, method = 'GET') {
    return new Promise((resolve, reject) => {
      const upload = method === 'POST';
      const req = https.request({ ca, hostname: '127.0.0.1', port: 8088, servername: 'kfive.local',
        path: '/api/v1/datasets' + path, method, signal: AbortSignal.timeout(15000),
        headers: { host: 'kfive.local', authorization: 'Bearer ' + owner.token,
          ...(upload ? { 'content-type': 'multipart/form-data; boundary=' + boundary, 'content-length': body.length } : {}) } },
      res => {
        const chunks = [];
        res.on('data', chunk => chunks.push(chunk));
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, bytes: Buffer.concat(chunks) }));
      });
      req.on('error', reject);
      req.end(upload ? body : undefined);
    });
  }
  const list = async () => (await request('/datasets', owner)).data.datasets;
  assert.deepEqual(await list(), []);
  try {
    const uploaded = await exchange('', 'POST');
    assert.equal(uploaded.status, 201);
    const parent = JSON.parse(uploaded.bytes).data.dataset;
    const id = parent.id;
    const original = await exchange('/' + id + '/download');
    assert.equal(original.status, 200);
    assert.deepEqual(original.bytes, source);
    assert.equal(original.headers.digest, 'sha-256=' + createHash('sha256').update(source).digest('base64'));
    const child = (await request('/datasets/' + id + '/derive', owner, 'POST',
      { transform: { trimStrings: true, dropDuplicateRows: true } }, 201)).data.dataset;
    assert.equal(child.parentDatasetId, id);
    if (candidateMode) {
      for (const value of [owner.id, id, child.id]) assert.match(value, /^[a-f0-9]{24}$/);
      assert.equal(Object.hasOwn(parent, 'quotaSlot'), false);
      assert.equal(Object.hasOwn(child, 'quotaSlot'), false);
      const query = `const {MongoClient,ObjectId}=require('mongodb');
        (async()=>{const c=new MongoClient(process.env.MONGODB_URL);try{await c.connect();
        const records=await c.db().collection('datasets').find({ownerId:new ObjectId('${owner.id}')},
        {projection:{_id:1,quotaSlot:1}}).sort({quotaSlot:1}).limit(3).toArray();
        console.log(JSON.stringify(records))}finally{await c.close()}})().catch(()=>process.exit(1))`;
      const rows = JSON.parse(k('exec', 'deployment/backend', '--', 'node', '-e', query));
      assert.deepEqual(rows, [{ _id: id, quotaSlot: 0 }, { _id: child.id, quotaSlot: 1 }]);
      report.checks.push('Candidate stored private owner slots zero and one for original and derived records.');
    }
    const cleaned = await exchange('/' + child.id + '/download');
    assert.equal(cleaned.status, 200);
    assert.deepEqual(JSON.parse(cleaned.bytes), [{ name: 'café' }]);
    await request('/datasets/' + child.id + '/download', other, 'GET', undefined, 404);
    await request('/datasets/' + id, owner, 'DELETE', undefined, 409);
    report.checks.push('HTTPS multipart original, SHA-256 download, derived Unicode JSON, owner isolation and parent deletion guard passed.');
  } finally {
    for (const row of (await list()).sort((a, b) => b.generation - a.generation)) {
      await request('/datasets/' + row.id, owner, 'DELETE');
    }
    assert.deepEqual(await list(), []);
  }
}
module.exports = { verifyDataset, verifyCandidateImage };
