'use strict';
const { MongoClient, ObjectId } = require('mongoose').mongo;
const { readFile } = require('node:fs/promises');
const migration = 'rag-legacy-indexing-v1';
const oid = /^[a-f\d]{24}$/;
const legacy = { status: 'indexing', indexingLease: { $exists: false },
  indexingGeneration: { $exists: false }, indexedAt: { $exists: false } };

// Explicit owner and bounded, content-free manifest. Age is not evidence that
// an unfenced synchronous writer stopped; inspection never changes data.
async function inspect(db, ownerId, after) {
  if (typeof ownerId !== 'string' || !oid.test(ownerId)
    || (after !== undefined && (typeof after !== 'string' || !oid.test(after)))) throw new Error('Invalid owner/cursor');
  const rows = await db.collection('ragsources').find({ ...legacy, ownerId: new ObjectId(ownerId),
    updatedAt: { $type: 'date' }, contentHash: /^[a-f\d]{64}$/,
    ...(after ? { _id: { $gt: new ObjectId(after) } } : {}) })
    .project({ _id: 1, updatedAt: 1, contentHash: 1 }).sort({ _id: 1 }).limit(100).toArray();
  return { migration, database: db.databaseName, ownerId,
    sources: rows.map(row => ({ id: String(row._id), updatedAt: row.updatedAt.toISOString(), contentHash: row.contentHash })),
    nextAfter: rows.length === 100 ? String(rows.at(-1)._id) : null };
}

async function reconcile(db, manifest, writersStopped = false) {
  if (!writersStopped) throw new Error('Stop every legacy writer before applying');
  if (manifest?.migration !== migration || manifest.database !== db.databaseName
    || typeof manifest.ownerId !== 'string' || !oid.test(manifest.ownerId)
    || !Array.isArray(manifest.sources) || manifest.sources.length > 100) throw new Error('Invalid reconciliation manifest');
  const seen = new Set();
  // Validate the whole manifest before the first write.
  for (const row of manifest.sources) {
    if (!row || typeof row.id !== 'string' || !oid.test(row.id) || seen.has(row.id)
      || typeof row.contentHash !== 'string' || !/^[a-f\d]{64}$/.test(row.contentHash)
      || typeof row.updatedAt !== 'string' || !Number.isFinite(Date.parse(row.updatedAt))
      || new Date(row.updatedAt).toISOString() !== row.updatedAt) throw new Error('Invalid reconciliation row');
    seen.add(row.id);
  }
  const result = { migration, inspected: manifest.sources.length, transitioned: 0, skipped: 0 };
  for (const row of manifest.sources) {
    const write = await db.collection('ragsources').updateOne({ ...legacy,
      _id: new ObjectId(row.id), ownerId: new ObjectId(manifest.ownerId),
      contentHash: row.contentHash, updatedAt: new Date(row.updatedAt) },
    { $set: { status: 'failed', errorCode: 'RAG_INGESTION_FAILED' }, $currentDate: { updatedAt: true } });
    result.transitioned += write.modifiedCount;
    result.skipped += write.matchedCount ? 0 : 1;
  }
  return result;
}
module.exports = { inspect, reconcile };
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    const values = new Map();
    for (const arg of args) {
      const match = /^(--owner|--after|--manifest)=(.+)$/.exec(arg);
      const key = match ? match[1] : arg;
      if (values.has(key) || (!match && !['--apply', '--writers-stopped'].includes(arg))) throw new Error('Invalid options');
      values.set(key, match ? match[2] : true);
    }
    const apply = values.has('--apply');
    if (!process.env.MONGODB_URL || (apply
      ? !values.has('--manifest') || !values.has('--writers-stopped') || values.has('--owner') || values.has('--after')
      : !values.has('--owner') || values.has('--manifest') || values.has('--writers-stopped'))) throw new Error('Invalid mode');
    const client = new MongoClient(process.env.MONGODB_URL);
    try {
      await client.connect();
      const result = apply
        ? await reconcile(client.db(), JSON.parse(await readFile(values.get('--manifest'), 'utf8')), true)
        : await inspect(client.db(), values.get('--owner'), values.get('--after'));
      console.log(JSON.stringify(result, null, 2));
    } finally { await client.close(); }
  })().catch(() => { console.error('Legacy reconciliation failed; inspect state before retrying. No source or vector deletion is performed by this migration.'); process.exitCode = 1; });
}
