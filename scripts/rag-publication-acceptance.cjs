'use strict';
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

// Caller supplies an isolated, connected MongoDB. Vector adapter is synthetic;
// Mongo publication and ownership transitions use production code.
async function verify() {
  const { RagService, mongooseRagSourceRepository: repository } = require('../backend/dist/services/ragService');
  const { RagIndexingLease } = require('../backend/dist/services/ragIndexingLease');
  const collection = mongoose.connection.collection('ragsources');
  const ownerId = String(new mongoose.Types.ObjectId());
  const vectors = new Map(); let deletes = 0;
  const provider = { id: 'ollama', capabilities: { embeddings: true }, healthCheck: async () => true,
    embed: async ({ model, input }) => ({ provider: 'ollama', model, embeddings: input.map(() => [1, 0.5]) }) };
  const store = { healthCheck: async () => true, getMaxBatchSize: async () => 8,
    getOrCreateCollection: async (name, metadata) => ({ id: 'publication-fixture', name, metadata }),
    upsert: async (_id, rows) => rows.forEach(row => vectors.set(row.id, row)),
    deleteWhere: async () => { deletes++; vectors.clear(); } };
  const config = { aiEmbeddingModel: 'fixture', ragBackgroundIndexingEnabled: true };
  const createService = repo => new RagService(repo, provider, store, config, async () => undefined, async () => undefined);
  try {
    const source = await createService(repository).ingest(ownerId, { name: 'Ambiguous publication', mediaType: 'text/plain', content: 'Persisted fact' });
    const claim = await new RagIndexingLease().claim(source.id);
    const service = createService({ ...repository, markReady: async (...args) => {
      const ready = await repository.markReady(...args); assert.equal(ready.status, 'ready');
      throw new Error('simulated lost acknowledgement after actual Mongo commit');
    } });
    await assert.rejects(() => service.executeIndexingClaim(claim));
    const persisted = await collection.findOne({ _id: new mongoose.Types.ObjectId(source.id) });
    assert.equal(persisted.status, 'ready'); assert.equal(persisted.indexingGeneration, claim.token);
    assert.equal(persisted.contentSnapshot, undefined); assert.equal(deletes, 0);
    assert.equal(vectors.size, 1); assert.equal([...vectors.values()][0].metadata.indexingGeneration, claim.token);
    assert.equal(await repository.markFailed(ownerId, source.id, 'RAG_INGESTION_FAILED', undefined, claim), false);
    return 'Actual Mongo ready commit followed by simulated lost acknowledgement retains ready generation and vectors; fenced failure reports false and cannot authorize cleanup';
  } finally {
    await collection.deleteMany({ ownerId: new mongoose.Types.ObjectId(ownerId) });
    assert.equal(await collection.countDocuments({ ownerId: new mongoose.Types.ObjectId(ownerId) }), 0);
  }
}
module.exports = { verify };
