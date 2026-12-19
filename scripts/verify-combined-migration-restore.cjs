'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { MongoClient, BSON, ObjectId } = require('mongoose').mongo;
const migrations = [
  '20261210-workflow-quota-index', '20261210-workflow-run-quota-index',
  '20261211-workflow-active-owner-index', '20261217-dataset-quota-index',
].map(name => require('./migrations/' + name + '.cjs'));

async function snapshot(db) {
  const records = {};
  for (const { name } of await db.listCollections({ type: 'collection' }).toArray()) {
    const digest = createHash('sha256');
    let count = 0;
    for await (const row of db.collection(name).find().sort({ _id: 1 })) {
      digest.update(BSON.serialize(row));
      count++;
    }
    records[name] = { count, digest: digest.digest('hex') };
  }
  return records;
}

async function main() {
  const client = new MongoClient('mongodb://127.0.0.1:27017');
  try {
    await client.connect();
    const db = client.db('combined_rollout_restore_fixture');
    const original = await snapshot(db);
    for (const name of ['workflows','workflowruns','datasets']) assert.ok(original[name], 'Missing restored collection ' + name);
    const ownerId = new ObjectId();
    const workflowId = new ObjectId();
    await db.collection('workflows').insertOne({ _id: workflowId, ownerId, name: 'Legacy fixture' });
    await db.collection('workflowruns').insertMany([
      { ownerId, workflowId, status: 'running' }, { ownerId, workflowId, status: 'succeeded', quotaSlot: 3 },
    ]);
    await db.collection('datasets').insertMany([{ ownerId, kind: 'original' }, { ownerId, kind: 'derived', quotaSlot: 2 }]);
    const before = await snapshot(db);
    const initial = [];
    for (const migration of migrations) initial.push(await migration.migrate(db, false));
    for (let pass = 0; pass < 2; pass++) {
      for (const migration of migrations) assert.equal((await migration.migrate(db, true)).valid, true);
      assert.deepEqual(await snapshot(db), before);
    }
    for (const migration of migrations) assert.equal((await migration.migrate(db, false)).valid, true);
    console.log(JSON.stringify({ status:'PASS', finishedAt:new Date().toISOString(),
      initiallyPresent:initial.map(row => ({ migration:row.migration, valid:row.valid })),
      archiveDocuments:Object.values(original).reduce((sum,row) => sum + row.count, 0), syntheticRecordsAdded:5, verifiedMigrations:migrations.length, applyPasses:2, collectionsCompared:Object.keys(before).length,
      documentsCompared:Object.values(before).reduce((sum, row) => sum + row.count, 0),
      targetCounts:Object.fromEntries(['workflows','workflowruns','datasets'].map(name => [name,before[name].count])) }, null, 2));
  } finally { await client.close(); }
}
main().catch(error => { console.error(error.name); process.exitCode = 1; });
