'use strict';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { inspect, reconcile } = require('./migrations/20261122-rag-legacy-indexing.cjs');

async function verify() {
  const db = mongoose.connection.db;
  const sources = db.collection('ragsources');
  const ownerId = new mongoose.Types.ObjectId();
  const otherOwner = new mongoose.Types.ObjectId();
  const rows = Array.from({ length: 108 }, (_, i) => ({
    _id: new mongoose.Types.ObjectId(), ownerId, status: 'indexing',
    contentHash: 'a'.repeat(64), updatedAt: new Date('2026-01-01T00:00:00Z'),
    name: `Legacy ${i}`, contentSnapshot: 'Preserve this private text',
  }));
  rows[101].indexingLease = { token: 'active' };
  rows[102].status = 'ready';
  rows[103].indexingGeneration = 'published';
  rows[104].indexedAt = new Date();
  rows[105].ownerId = otherOwner;
  rows[106].indexingLease = null; // Ambiguous metadata is never selected.
  rows[107].status = 'queued';
  try {
    await sources.insertMany(rows);
    const before = await sources.find({ _id: { $in: rows.map(row => row._id) } }).sort({ _id: 1 }).toArray();
    const page = await inspect(db, String(ownerId));
    assert.equal(page.sources.length, 100);
    assert.equal(JSON.stringify(page).includes('Preserve this private text'), false);
    assert.equal(JSON.stringify(page).includes('Legacy '), false);
    const tail = await inspect(db, String(ownerId), page.nextAfter);
    assert.equal(tail.sources.length, 1); assert.equal(tail.nextAfter, null);
    assert.deepEqual(await sources.find({ _id: { $in: rows.map(row => row._id) } }).sort({ _id: 1 }).toArray(), before);
    await assert.rejects(() => reconcile(db, page));
    await assert.rejects(() => reconcile(db, { ...page, database: 'wrong-database' }, true));
    await assert.rejects(() => reconcile(db, { ...page, sources: [...page.sources.slice(0, 1), { id: 'bad' }] }, true));
    await assert.rejects(() => reconcile(db, { ...page, sources: [page.sources[0], page.sources[0]] }, true));
    assert.equal(await sources.countDocuments({ ownerId, status: 'failed' }), 0);
    // Changes between inspection and application must invalidate the exact row.
    await sources.updateOne({ _id: rows[0]._id }, { $set: { status: 'ready' } });
    await sources.updateOne({ _id: rows[1]._id }, { $set: { indexingLease: { token: 'new-worker' } } });
    await sources.updateOne({ _id: rows[2]._id }, { $set: { updatedAt: new Date('2026-01-02T00:00:00Z') } });
    await sources.updateOne({ _id: rows[3]._id }, { $set: { contentHash: 'b'.repeat(64) } });
    await sources.updateOne({ _id: rows[4]._id }, { $set: { ownerId: otherOwner } });
    const result = await reconcile(db, page, true);
    assert.equal(result.transitioned, 95); assert.equal(result.skipped, 5);
    const repeat = await reconcile(db, page, true);
    assert.equal(repeat.transitioned, 0); assert.equal(repeat.skipped, 100);
    assert.equal((await reconcile(db, tail, true)).transitioned, 1);
    const after = await sources.find({ _id: { $in: rows.map(row => row._id) } }).sort({ _id: 1 }).toArray();
    assert.equal(after.length, before.length);
    for (let i = 5; i <= 100; i++) {
      const actual = { ...after[i] }; const prior = { ...before[i] };
      assert.equal(actual.status, 'failed'); assert.equal(actual.errorCode, 'RAG_INGESTION_FAILED');
      delete actual.status; delete actual.errorCode; delete actual.updatedAt;
      delete prior.status; delete prior.updatedAt;
      assert.deepEqual(actual, prior);
    }
    assert.deepEqual(after.slice(101), before.slice(101));
    return 'Legacy reconciliation: read-only 100-record owner-scoped pages, content-free manifests, stopped-writer requirement, whole-manifest validation, exact identity/version/state fencing, idempotence, and preservation of source data/active/published/other-owner records pass against real MongoDB';
  } finally {
    await sources.deleteMany({ _id: { $in: rows.map(row => row._id) } });
    assert.equal(await sources.countDocuments({ _id: { $in: rows.map(row => row._id) } }), 0);
  }
}
module.exports = { verify };
