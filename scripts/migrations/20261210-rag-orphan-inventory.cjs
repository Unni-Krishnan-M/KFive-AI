'use strict';
const PAGE_SIZE = 20;
const namePattern = /^kfive-rag-v1-[a-f\d]{32}$/;

// Discovery only: absence of Mongo references is not proof of ownership and
// must never automatically authorize registry enrollment or vector deletion.
async function inspect(db, vectors, offset = 0) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1_000_000
    || !/^[a-f\d]{64}$/.test(vectors.namespaceId)) throw new Error('Invalid namespace or offset');
  const page = await vectors.listCollections(offset, PAGE_SIZE);
  if (!Array.isArray(page) || page.length > PAGE_SIZE) throw new Error('Invalid collection page');
  const seen = new Set();
  for (const c of page) {
    if (!c || typeof c.id !== 'string' || !c.id.length || c.id.length > 256
      || typeof c.name !== 'string' || seen.has(c.id)) throw new Error('Invalid collection identity');
    seen.add(c.id);
  }
  const rows = [];
  let unrelated = 0;
  for (const c of page) {
    if (!namePattern.test(c.name)) { unrelated++; continue; }
    const source = await db.collection('ragsources').findOne({ $or: [
      { collectionId: c.id }, { collectionName: c.name },
    ] }, { projection: { _id: 1 } });
    const registration = await db.collection('ragvectorregistries').findOne({ namespaceId: vectors.namespaceId,
      $or: [{ collectionId: c.id }, { name: c.name }],
    }, { projection: { _id: 1 } });
    const metadataMatches = c.metadata?.chunkingVersion === 1 && c.metadata?.['hnsw:space'] === 'cosine';
    rows.push({ collectionId: c.id, name: c.name, sourceReference: !!source,
      registryReference: !!registration, metadataMatches,
      classification: registration ? 'registry-referenced' : source ? 'source-referenced'
        : metadataMatches ? 'unreferenced-review-required' : 'unreferenced-metadata-mismatch' });
  }
  return { inventory: 'rag-orphan-collections-v1', readOnly: true, database: db.databaseName,
    namespaceId: vectors.namespaceId, offset, inspected: page.length, unrelated, rows,
    nextOffset: page.length === PAGE_SIZE && offset + PAGE_SIZE <= 1_000_000 ? offset + PAGE_SIZE : null,
    paginationLimitReached: page.length === PAGE_SIZE && offset + PAGE_SIZE > 1_000_000,
    authorizesEnrollmentOrDeletion: false };
}
module.exports = { inspect };
if (require.main === module) {
  (async () => {
    const args = process.argv.slice(2);
    if (args.length > 1 || (args.length && !/^--offset=\d+$/.test(args[0]))) throw new Error('Only --offset is supported');
    if (!process.env.MONGODB_URL || !process.env.CHROMA_URL) throw new Error('Supply approved datastore configuration');
    const { MongoClient } = require('mongoose').mongo;
    const { ChromaClient } = require('../../backend/dist/services/chromaClient');
    const client = new MongoClient(process.env.MONGODB_URL);
    try {
      await client.connect();
      console.log(JSON.stringify(await inspect(client.db(), new ChromaClient({ baseUrl: process.env.CHROMA_URL }),
        args.length ? Number(args[0].slice('--offset='.length)) : 0), null, 2));
    } finally { await client.close(); }
  })().catch(() => { console.error('Orphan inventory failed; no registry, source or vector mutations were performed.'); process.exitCode = 1; });
}
