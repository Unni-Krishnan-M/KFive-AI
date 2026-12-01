import { CleanupVectorStore, RagVectorCleanup } from './ragVectorCleanup';

const ownerId = '64b000000000000000000001';
const sourceId = '64b000000000000000000002';
const live = '12345678-1234-1234-1234-123456789abc';
const stale = '87654321-1234-1234-1234-123456789abc';
const collection = { id: '12345678-1234-1234-1234-123456789abc', name: `kfive-rag-v1-${'a'.repeat(32)}`,
  metadata: { chunkingVersion: 1, 'hnsw:space': 'cosine' } };
function vector(generation: string | undefined = live, chunkIndex = 0) {
  return { id: `${sourceId}:${generation ? `${generation}:` : ''}${chunkIndex}`, metadata: {
    sourceId, ownerId, scopeKey: 'global', chunkingVersion: 1, chunkIndex,
    ...(generation ? { indexingGeneration: generation } : {}),
  } };
}
function setup(rows = [vector(live), vector(stale)]) {
  const vectors: CleanupVectorStore = {
    listCollections: jest.fn().mockResolvedValue([collection]),
    listRecordMetadata: jest.fn().mockResolvedValue(rows), deleteIds: jest.fn().mockResolvedValue(undefined),
  };
  const sources = jest.fn().mockResolvedValue([{ _id: sourceId, ownerId, status: 'ready', collectionId: collection.id, indexingGeneration: live }]);
  const report = jest.fn(); const worker = new RagVectorCleanup(vectors, report, sources,
    async (collections) => collections.map(row => ({ ...row, registeredOwnerId: ownerId })));
  return { vectors, sources, report, worker };
}

describe('RagVectorCleanup', () => {
  it('does not scan unregistered collections when no namespace binding exists', async () => {
    const { vectors, sources, report } = setup();
    const worker = new RagVectorCleanup(vectors, report, sources);
    await worker.sweepPage();
    expect(vectors.listRecordMetadata).not.toHaveBeenCalled();
    expect(vectors.deleteIds).not.toHaveBeenCalled();
  });

  it('deletes only obsolete generation IDs while retaining the published generation', async () => {
    const { worker, vectors, sources } = setup(); await worker.sweepPage();
    expect(sources).toHaveBeenCalledWith([sourceId]);
    expect(vectors.deleteIds).toHaveBeenCalledWith(collection.id, [vector(stale).id]);
  });

  it('preserves a current writer and legacy writers without clock-based expiry assumptions', async () => {
    const { worker, vectors, sources } = setup();
    sources.mockResolvedValue([{ _id: sourceId, ownerId, status: 'indexing', indexingLease: { token: live } }]);
    await worker.sweepPage(); expect(vectors.deleteIds).toHaveBeenCalledWith(collection.id, [vector(stale).id]);
    (vectors.deleteIds as jest.Mock).mockClear();
    sources.mockResolvedValue([{ _id: sourceId, ownerId, status: 'indexing' }]);
    await worker.sweepPage(); expect(vectors.deleteIds).not.toHaveBeenCalled();
  });

  it('finds orphaned late writes on later complete scans without retaining tombstones', async () => {
    const { worker, vectors, sources } = setup(); sources.mockResolvedValue([]);
    (vectors.listRecordMetadata as jest.Mock).mockResolvedValueOnce([]).mockResolvedValueOnce([vector(stale)]);
    await worker.sweepPage(); expect(vectors.deleteIds).not.toHaveBeenCalled();
    await worker.sweepPage(); expect(vectors.deleteIds).toHaveBeenCalledWith(collection.id, [vector(stale).id]);
    expect(vectors.listCollections).toHaveBeenNthCalledWith(2, 0, 20);
  });

  it('preserves foreign-owner metadata even when the source no longer exists', async () => {
    const foreign = vector(stale); foreign.metadata.ownerId = '64b000000000000000000099';
    const { worker, vectors, sources } = setup([foreign]); sources.mockResolvedValue([]);
    await worker.sweepPage();
    expect(sources).not.toHaveBeenCalled(); expect(vectors.deleteIds).not.toHaveBeenCalled();
  });

  it.each(['queued', 'failed'])('cleans unpublishable %s attempts', async status => {
    const { worker, vectors, sources } = setup(); sources.mockResolvedValue([{ _id: sourceId, ownerId, status }]);
    await worker.sweepPage(); expect(vectors.deleteIds).toHaveBeenCalledWith(collection.id, [vector(live).id, vector(stale).id]);
  });

  it('preserves legacy ready vectors and unknown or mismatched metadata', async () => {
    const legacy = vector(); delete legacy.metadata.indexingGeneration; legacy.id = `${sourceId}:0`;
    const foreign = vector(stale); foreign.metadata.ownerId = '64b000000000000000000099';
    const malformed = vector(stale); malformed.id = 'unrelated-vector';
    const { worker, vectors, sources } = setup([legacy, foreign, malformed]);
    sources.mockResolvedValue([{ _id: sourceId, ownerId, status: 'ready', collectionId: collection.id }]);
    await worker.sweepPage(); expect(vectors.deleteIds).not.toHaveBeenCalled();
  });

  it('skips unrelated collections and performs no deletion on database failure', async () => {
    const { worker, vectors, sources, report } = setup();
    (vectors.listCollections as jest.Mock).mockResolvedValueOnce([{ ...collection, name: 'another-application' }]);
    await worker.sweepPage(); expect(vectors.listRecordMetadata).not.toHaveBeenCalled();
    sources.mockRejectedValue(new Error('private database details'));
    await worker.sweepPage(); expect(vectors.deleteIds).not.toHaveBeenCalled(); expect(report).toHaveBeenCalledWith();
  });

  it('bounds pages and adjusts offsets after successful deletion', async () => {
    const rows = Array.from({ length: 100 }, (_, i) => vector(i < 50 ? live : stale, i % 50));
    const { worker, vectors } = setup(rows);
    await worker.sweepPage(); await worker.sweepPage();
    expect(vectors.listRecordMetadata).toHaveBeenNthCalledWith(1, collection.id, 0, 100);
    expect(vectors.listRecordMetadata).toHaveBeenNthCalledWith(2, collection.id, 50, 100);
  });

  it('serializes scans and drains an active operation on stop', async () => {
    const { worker, vectors } = setup(); let finish!: (value: []) => void;
    (vectors.listCollections as jest.Mock).mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const first = worker.sweepPage(); expect(worker.sweepPage()).toBe(first);
    let stopped = false; const stop = worker.stop().then(() => { stopped = true; });
    await Promise.resolve(); expect(stopped).toBe(false); finish([]); await stop;
    expect(vectors.listCollections).toHaveBeenCalledTimes(1);
  });
});
