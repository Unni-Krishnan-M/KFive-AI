'use strict';
const { MongoClient } = require('mongoose').mongo;
const { ChromaClient } = require('../../backend/dist/services/chromaClient');

// Data-only enrollment: requires the additive registry index created by the
// application schema. No vector/source mutation, even in --apply mode.
async function enroll(db, vectors, apply = false) {
  const registry = db.collection('ragvectorregistries');
  if (apply) {
    const indexes = await registry.listIndexes().toArray();
    if (!indexes.some(index => index.unique && index.key.namespaceId === 1 && index.key.collectionId === 1 && Object.keys(index.key).length === 2)) {
      throw new Error('Initialize the application registry schema before enrollment');
    }
  }
  const result = { inspected: 0, matched: 0, missing: 0, mismatched: 0, inserted: 0, apply };
  let after;
  while (true) {
    const rows = await db.collection('ragsources').find({ collectionId: { $type: 'string' },
      collectionName: /^kfive-rag-v1-[a-f\d]{32}$/, ...(after ? { _id: { $gt: after } } : {}) })
      .project({ _id: 1, ownerId: 1, collectionId: 1, collectionName: 1 }).sort({ _id: 1 }).limit(100).toArray();
    if (!rows.length) break;
    for (const source of rows) {
      result.inspected++;
      if (!/^[a-f\d]{24}$/.test(String(source.ownerId))) { result.mismatched++; continue; }
      let collection;
      try { collection = await vectors.getCollection(source.collectionName); }
      catch (error) { if (error.code === 'NOT_FOUND') { result.missing++; continue; } throw error; }
      if (collection.id !== source.collectionId || collection.name !== source.collectionName
        || collection.metadata?.chunkingVersion !== 1 || collection.metadata?.['hnsw:space'] !== 'cosine') {
        result.mismatched++; continue;
      }
      result.matched++;
      if (apply) {
        const values = { namespaceId: vectors.namespaceId, collectionId: collection.id, name: collection.name, ownerId: source.ownerId };
        const write = await registry.updateOne(values, { $setOnInsert: values }, { upsert: true });
        result.inserted += write.upsertedCount;
      }
    }
    after = rows.at(-1)._id;
  }
  return result;
}
module.exports = { enroll };
if (require.main === module) {
  (async () => {
    if (!process.env.MONGODB_URL || !process.env.CHROMA_URL) throw new Error('Supply approved MongoDB/Chroma configuration');
    if (process.argv.slice(2).some(arg => arg !== '--apply')) throw new Error('Only --apply is supported');
    const mongo = new MongoClient(process.env.MONGODB_URL);
    try {
      await mongo.connect();
      console.log(JSON.stringify(await enroll(mongo.db(), new ChromaClient({ baseUrl: process.env.CHROMA_URL }), process.argv.includes('--apply'))));
    } finally { await mongo.close(); }
  })().catch(() => { console.error('Vector registry enrollment failed; vector and source data were not modified'); process.exitCode = 1; });
}
