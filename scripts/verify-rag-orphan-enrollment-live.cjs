'use strict';
const a = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const { execFileSync } = require('node:child_process');
const mongoose = require('mongoose');
const { MongoClient, ObjectId } = mongoose.mongo;
const { RagVectorCleanup } = require('../backend/dist/services/ragVectorCleanup');
const { ChromaClient } = require('../backend/dist/services/chromaClient');
const { review, enroll } = require('./migrations/20261210-rag-orphan-enrollment.cjs');
a.deepEqual(process.argv.slice(2), ['--allow-live-test']);
const nonce = randomBytes(8).toString('hex'), label = `kfive-orphan-${nonce}`;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), label));
const docker = (...args) => execFileSync('docker', args, { encoding: 'utf8', timeout: 60000 }).trim();
const report = { status: 'RUNNING', startedAt: new Date().toISOString(), topology: 'isolated MongoDB 7 and Chroma 0.4.24; synthetic embeddings; no application datastore access', checks: [] };
const containers = []; let network, mongo, beforeVolumes;
function volumes() {
  const names = docker('volume', 'ls', '-q').split('\n').filter(Boolean);
  return names.length ? Object.fromEntries(JSON.parse(docker('volume', 'inspect', ...names)).map(v => [v.Name, [v.CreatedAt, v.Mountpoint]])) : {};
}
function launch(name, image, mount, command, extra = []) {
  const directory = path.join(scratch, name); fs.mkdirSync(directory, { mode: 0o700 });
  const id = docker('run', '-d', '--pull', 'never', '--init', '--name', `${label}-${name}`, '--label', `kfive.acceptance=${nonce}`,
    '--network', label, '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges:true',
    '--pids-limit', '256', '--memory', '1g', '--memory-swap', '1g', '--cpus', '2',
    '--mount', `type=bind,src=${directory},dst=${mount}`, ...extra, '--entrypoint', command[0], image, ...command.slice(1));
  containers.push(id);
  const info = JSON.parse(docker('inspect', id))[0];
  a.equal(info.Config.Labels['kfive.acceptance'], nonce);
  report.images ??= {}; report.images[name] = info.Image;
  return info.NetworkSettings.Networks[label].IPAddress;
}
async function main() {
  beforeVolumes = volumes();
  network = docker('network', 'create', '--internal', '--label', `kfive.acceptance=${nonce}`, label);
  const ip = launch('mongo', 'mongo:7', '/data/db', ['mongod', '--bind_ip_all']);
  const chromaIp = launch('chroma', 'chromadb/chroma:0.4.24', '/chroma/chroma', ['uvicorn', 'chromadb.app:app', '--host', '0.0.0.0', '--port', '8000'],
    ['-e', 'ANONYMIZED_TELEMETRY=false', '-e', 'IS_PERSISTENT=true', '-e', 'PERSIST_DIRECTORY=/chroma/chroma']);
  const baseUrl = `http://${chromaIp}:8000`, vectors = new ChromaClient({ baseUrl });
  const deadline = Date.now() + 60000;
  while (!await vectors.healthCheck().catch(() => false)) {
    if (Date.now() >= deadline) throw Error('Chroma readiness timeout');
    await new Promise(r => setTimeout(r, 250));
  }
  mongo = new MongoClient(`mongodb://${ip}:27017/orphan_acceptance`, { serverSelectionTimeoutMS: 30000 });
  await mongo.connect(); const db = mongo.db(), owner = new ObjectId();
  await db.collection('users').insertOne({ _id: owner, acceptance: nonce });
  const profile = { ownerId: String(owner), provider: 'ollama', model: 'acceptance-fixture', dimension: 3 };
  const name = 'kfive-rag-v1-' + createHash('sha256').update(`${profile.ownerId}\0${profile.provider}\0${profile.model}\0${profile.dimension}\0${1}`).digest('hex').slice(0, 32);
  const collection = await vectors.getOrCreateCollection(name, { chunkingVersion: 1, 'hnsw:space': 'cosine' });
  profile.collectionId = collection.id;
  const records = Array.from({ length: 101 }, (_, i) => {
    const sourceId = String(new ObjectId());
    return { id: sourceId + ':0', embedding: [1, (i + 1) / 128, 0.5], document: `private fixture ${i}`,
      metadata: { ownerId: String(owner), sourceId, chunkIndex: 0, scopeKey: 'global', chunkingVersion: 1, sourceName: 'private fixture' } };
  });
  for (let i = 0; i < records.length; i += 100) await vectors.upsert(collection.id, records.slice(i, i + 100));
  async function snapshot(collectionId = collection.id) {
    const response = await fetch(`${baseUrl}/api/v1/collections/${collectionId}/get`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ include: ['documents', 'embeddings', 'metadatas'], limit: 200 }), signal: AbortSignal.timeout(10000) });
    a.equal(response.status, 200); const result = await response.json();
    return result.ids.map((id, i) => [id, result.documents[i], result.embeddings[i], result.metadatas[i]]).sort((x, y) => x[0].localeCompare(y[0]));
  }
  const before = await snapshot(), manifest = await review(db, vectors, profile);
  await mongoose.connect(`mongodb://${ip}:27017/orphan_acceptance`, { autoIndex: false, autoCreate: false });
  let cleanupFailures = 0;
  const cleanup = new RagVectorCleanup(vectors, () => { cleanupFailures++; });
  for (let i = 0; i < 3; i++) await cleanup.sweepPage();
  a.equal(cleanupFailures, 0); a.deepEqual(await snapshot(), before);
  report.checks.push('Production cleanup with real Mongo registry/source lookups preserves all 101 vectors before enrollment');
  a.equal(manifest.vectorCount, 101); a.doesNotMatch(JSON.stringify(manifest), /private fixture/);
  a.equal(await db.collection('ragvectorregistries').countDocuments(), 0);
  const attest = { writersStopped: true, pairConfirmed: true };
  await a.rejects(enroll(db, vectors, manifest, attest));
  await db.collection('ragvectorregistries').createIndex({ namespaceId: 1, collectionId: 1 }, { unique: true });
  await a.rejects(enroll(db, vectors, manifest));
  await a.rejects(enroll(db, vectors, { ...manifest, namespaceId: '0'.repeat(64) }, attest));
  await db.collection('ragsources').insertOne({ _id: new ObjectId(records[0].metadata.sourceId) });
  await a.rejects(enroll(db, vectors, manifest, attest));
  await db.collection('ragsources').deleteOne({ _id: new ObjectId(records[0].metadata.sourceId) });
  const changed = { ...records[0], metadata: { ...records[0].metadata, scopeKey: 'project:' + String(new ObjectId()) } };
  await vectors.upsert(collection.id, [changed]);
  await a.rejects(enroll(db, vectors, manifest, attest));
  await vectors.upsert(collection.id, [{ ...records[0], metadata: { ...records[0].metadata, ownerId: String(new ObjectId()) } }]);
  await a.rejects(review(db, vectors, profile));
  await vectors.upsert(collection.id, [records[0]]);
  a.equal(await db.collection('ragvectorregistries').countDocuments(), 0);
  report.checks.push('101 real vectors span two metadata pages; inspection and missing index/attestation, namespace mismatch, surviving source, changed scope and mixed-owner refusal create no registrations');
  a.equal((await enroll(db, vectors, manifest, attest)).inserted, 1);
  a.equal((await enroll(db, vectors, manifest, attest)).inserted, 0);
  a.equal(await db.collection('ragvectorregistries').countDocuments(), 1);
  a.deepEqual(await snapshot(), before);
  a.equal(await db.collection('users').countDocuments({ _id: owner, acceptance: nonce }), 1);
  a.equal(await db.collection('ragsources').countDocuments(), 0);
  const registration = await db.collection('ragvectorregistries').findOne({});
  a.equal(String(registration.ownerId), String(owner)); a.equal(registration.collectionId, collection.id);
  a.equal(registration.namespaceId, vectors.namespaceId); a.equal(registration.name, name);
  report.checks.push('Enrollment and repeat application leave exactly one correctly bound registration, preserving all 101 documents, embeddings and metadata and the owner record');
  const control = await vectors.getOrCreateCollection('kfive-rag-v1-' + randomBytes(16).toString('hex'), { chunkingVersion: 1, 'hnsw:space': 'cosine' });
  await vectors.upsert(control.id, [records[0]]);
  const controlBefore = await snapshot(control.id);
  const foreignSource = String(new ObjectId()), malformedSource = String(new ObjectId());
  const protectedRecords = [
    { ...records[0], id: foreignSource + ':0', metadata: { ...records[0].metadata, sourceId: foreignSource, ownerId: String(new ObjectId()) } },
    { ...records[0], id: malformedSource + ':0', metadata: { ...records[0].metadata, sourceId: malformedSource, chunkingVersion: 2 } },
  ];
  await vectors.upsert(collection.id, protectedRecords);
  const readySource = { _id: new ObjectId(records[0].metadata.sourceId), ownerId: owner, status: 'ready', collectionId: collection.id };
  await db.collection('ragsources').insertOne(readySource);
  const protectedIds = new Set([records[0].id, ...protectedRecords.map(r => r.id)]);
  const protectedBefore = (await snapshot()).filter(row => protectedIds.has(row[0]));
  for (let i = 0; i < 8; i++) await cleanup.sweepPage();
  a.equal(cleanupFailures, 0);
  a.deepEqual(await snapshot(), protectedBefore);
  a.deepEqual(await snapshot(control.id), controlBefore);
  a.deepEqual(await db.collection('ragsources').findOne({ _id: readySource._id }), readySource);
  a.equal(await db.collection('ragvectorregistries').countDocuments(), 1);
  report.checks.push('After enrollment, production cleanup deletes exactly 100 orphan vectors while preserving the published source vector, foreign-owner and malformed vectors, unregistered control collection and source/registry records');
  await db.collection('ragsources').deleteOne({ _id: readySource._id });
  for (let i = 0; i < 4; i++) await cleanup.sweepPage();
  a.deepEqual(await snapshot(), protectedBefore.filter(row => row[0] !== records[0].id));
  await vectors.upsert(collection.id, [records[1]]);
  for (let i = 0; i < 4; i++) await cleanup.sweepPage();
  a.deepEqual(await snapshot(), protectedBefore.filter(row => row[0] !== records[0].id));
  a.deepEqual(await snapshot(control.id), controlBefore); a.equal(cleanupFailures, 0);
  await cleanup.stop();
  report.checks.push('Recurring production cleanup removes the later-deleted source vector and a subsequent late orphan write, preserving both protected vectors and the unregistered control');
  report.status = 'PASS';
}
(async () => {
  try { await main(); } catch (error) { report.status = 'FAIL'; report.error = error.message; process.exitCode = 1; }
  finally {
    try {
      await mongoose.disconnect();
      if (mongo) await mongo.close();
      for (const id of containers) {
        a.equal(JSON.parse(docker('inspect', id))[0].Config.Labels['kfive.acceptance'], nonce);
        docker('rm', '-f', '-v', id);
      }
      if (network) {
        a.equal(JSON.parse(docker('network', 'inspect', network))[0].Labels['kfive.acceptance'], nonce);
        docker('network', 'rm', network);
      }
      a.equal(docker('ps', '-aq', '--filter', `label=kfive.acceptance=${nonce}`), '');
      if (beforeVolumes) a.deepEqual(volumes(), beforeVolumes);
      report.checks.push('Exact labeled fixture containers/network removed; Docker volume inventory preserved');
    } catch (error) { report.status = 'FAIL'; report.cleanupError = error.message; process.exitCode = 1; }
    report.finishedAt = new Date().toISOString();
    fs.writeFileSync(path.join(__dirname, '../output/verification/rag-orphan-enrollment-live.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  }
})();
