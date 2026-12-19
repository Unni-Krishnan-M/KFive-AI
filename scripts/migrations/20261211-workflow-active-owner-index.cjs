'use strict';

// Additive migration. A conflicting active history requires operator reconciliation.
const { MongoClient } = require('mongoose').mongo;
const name = 'workflow_run_active_owner_unique_v1';
const key = { ownerId: 1 };
const filter = { status: { $in: ['queued', 'running', 'cancel-requested'] } };

async function inspect(collection) {
  const indexes = await collection.listIndexes().toArray().catch(error => {
    if (error.code === 26) return [];
    throw error;
  });
  const index = indexes.find(item => item.name === name);
  return index?.unique === true && JSON.stringify(index.key) === JSON.stringify(key)
    && JSON.stringify(index.partialFilterExpression) === JSON.stringify(filter);
}

async function migrate(db, apply = false) {
  const collection = db.collection('workflowruns');
  let valid = await inspect(collection);
  let conflictingOwners = 0;
  if (!valid) {
    const [duplicates] = await collection.aggregate([
      { $match: filter }, { $group: { _id: '$ownerId', count: { $sum: 1 } } },
      { $match: { count: { $gt: 1 } } }, { $count: 'owners' },
    ]).toArray();
    conflictingOwners = duplicates?.owners ?? 0;
    if (apply) {
      if (conflictingOwners) throw new Error('Multiple active Workflow runs exist for the same owner');
      await collection.createIndex(key, { name, unique: true, partialFilterExpression: filter });
      valid = await inspect(collection);
    }
  }
  return { migration: name, applied: apply, valid, conflictingOwners, dataChanged: false };
}

module.exports = { migrate };
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    if (!process.env.MONGODB_URL || (args.length && (args.length !== 1 || args[0] !== '--apply'))) {
      throw new Error('Expected MONGODB_URL and optionally --apply');
    }
    const client = new MongoClient(process.env.MONGODB_URL);
    try {
      await client.connect();
      const result = await migrate(client.db(), args.length === 1);
      console.log(JSON.stringify(result));
      if (!result.valid) process.exitCode = 1;
    } finally { await client.close(); }
  })().catch(() => {
    console.error('Workflow active owner index migration failed. Inspect existing indexes and active runs.');
    process.exitCode = 1;
  });
}
