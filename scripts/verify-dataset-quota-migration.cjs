'use strict';

const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { MongoClient, ObjectId } = require('mongoose').mongo;
const { migrate } = require('./migrations/20261217-dataset-quota-index.cjs');

async function main() {
  const client = new MongoClient('mongodb://127.0.0.1:27017');
  try {
    await client.connect();
    const db = client.db('dataset_migration_' + randomUUID().replaceAll('-', ''));
    const collection = db.collection('datasets');
    assert.equal((await migrate(db)).valid, false);
    assert.equal((await db.listCollections().toArray()).length, 0);
    const ownerId = new ObjectId();
    await collection.insertMany([{ ownerId }, { ownerId }, { ownerId, quotaSlot: 99 }]);
    const before = await collection.find().sort({ _id: 1 }).toArray();
    for (let i = 0; i < 2; i++) assert.equal((await migrate(db, true)).valid, true);
    assert.equal((await migrate(db)).valid, true);
    assert.deepEqual(await collection.find().sort({ _id: 1 }).toArray(), before);
    await assert.rejects(collection.insertOne({ ownerId, quotaSlot: 99 }), { code: 11000 });
    await collection.insertOne({ ownerId: new ObjectId(), quotaSlot: 99 });
    const incompatible = client.db(db.databaseName + '_conflict');
    await incompatible.collection('datasets').insertMany([{ ownerId, quotaSlot: 3 }, { ownerId, quotaSlot: 3 }]);
    await assert.rejects(migrate(incompatible, true), { code: 11000 });
    assert.equal(await incompatible.collection('datasets').countDocuments(), 2);
    assert.equal((await migrate(incompatible)).valid, false);
    console.log(JSON.stringify({ status: 'PASS', checkedAt: new Date().toISOString(), preservedRecords: before.length,
      idempotent: true, duplicateSlotRejected: true, separateOwnerAdmitted: true, conflictingRecordsPreserved: 2 }));
  } finally { await client.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
