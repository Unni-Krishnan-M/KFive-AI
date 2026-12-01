import { registeredVectorCollections, RegisteredVectorCollection } from './ragVectorRegistry';
import { RagSourceModel } from '@/models/RagSource';
import { ChromaCollection, ChromaMetadata } from './chromaClient';

interface CleanupSource {
  _id: unknown;
  ownerId: unknown;
  projectId?: unknown;
  status: string;
  collectionId?: string;
  indexingGeneration?: string;
  indexingLease?: { token?: string };
}

export interface CleanupVectorStore {
  readonly namespaceId?: string;
  listCollections(offset: number, limit: number): Promise<ChromaCollection[]>;
  listRecordMetadata(collectionId: string, offset: number, limit: number): Promise<Array<{ id: string; metadata: ChromaMetadata | null }>>;
  deleteIds(collectionId: string, ids: string[]): Promise<void>;
}

interface VectorIdentity { id: string; sourceId: string; ownerId: string; scope: string; generation?: string }
const objectId = /^[a-f\d]{24}$/;
const generationId = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/;

function identity(row: { id: string; metadata: ChromaMetadata | null }): VectorIdentity | undefined {
  const metadata = row.metadata;
  if (!metadata || typeof metadata.sourceId !== 'string' || !objectId.test(metadata.sourceId)
    || typeof metadata.ownerId !== 'string' || !objectId.test(metadata.ownerId)
    || typeof metadata.scopeKey !== 'string' || !/^(global|project:[a-f\d]{24})$/.test(metadata.scopeKey)
    || metadata.chunkingVersion !== 1 || !Number.isInteger(metadata.chunkIndex)
    || Number(metadata.chunkIndex) < 0 || Number(metadata.chunkIndex) >= 64) return undefined;
  const generation = metadata.indexingGeneration;
  if (generation !== undefined && (typeof generation !== 'string' || !generationId.test(generation))) return undefined;
  const expected = generation ? `${metadata.sourceId}:${generation}:${metadata.chunkIndex}` : `${metadata.sourceId}:${metadata.chunkIndex}`;
  if (row.id !== expected) return undefined;
  return { id: row.id, sourceId: metadata.sourceId, ownerId: metadata.ownerId, scope: metadata.scopeKey, generation };
}

const readSources = async (ids: string[]): Promise<CleanupSource[]> => RagSourceModel.find({ _id: { $in: ids } })
  .select({ _id: 1, ownerId: 1, projectId: 1, status: 1, collectionId: 1, indexingGeneration: 1, indexingLease: 1 })
  .lean() as unknown as Promise<CleanupSource[]>;

// Repeated complete scans also catch writes that arrive after source deletion.
// No TTL tombstone or assumed upper bound on remote write completion is needed.
export class RagVectorCleanup {
  private collections: RegisteredVectorCollection[] = [];
  private collectionOffset = 0;
  private recordOffset = 0;
  private lastCollectionPage = false;
  private running?: Promise<void>;
  private timer?: NodeJS.Timeout;

  constructor(
    private readonly vectors: CleanupVectorStore,
    private readonly reportFailure: () => void,
    private readonly sources: (ids: string[]) => Promise<CleanupSource[]> = readSources,
    private readonly registered: (collections: ChromaCollection[]) => Promise<RegisteredVectorCollection[]> =
      (collections) => registeredVectorCollections(vectors.namespaceId, collections),
  ) {}

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => { void this.sweepPage(); }, 5000);
    this.timer.unref();
    void this.sweepPage();
  }

  async stop(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }

  sweepPage(): Promise<void> {
    if (this.running) return this.running;
    this.running = this.processPage().catch(() => {
      // One damaged or unavailable collection must not starve the rest.
      this.collections.shift(); this.recordOffset = 0;
      this.reportFailure();
    }).finally(() => { this.running = undefined; });
    return this.running;
  }

  private async processPage(): Promise<void> {
    if (!this.collections.length) {
      if (this.lastCollectionPage) this.collectionOffset = 0;
      const page = await this.vectors.listCollections(this.collectionOffset, 20);
      this.collectionOffset += page.length;
      this.lastCollectionPage = page.length < 20;
      this.collections = (await this.registered(page)).filter((collection) => /^kfive-rag-v1-[a-f\d]{32}$/.test(collection.name)
        && collection.metadata?.chunkingVersion === 1 && collection.metadata?.['hnsw:space'] === 'cosine');
      if (!this.collections.length) return;
    }
    const collection = this.collections[0];
    const rows = await this.vectors.listRecordMetadata(collection.id, this.recordOffset, 100);
    const candidates = rows.map(identity).filter((row): row is VectorIdentity =>
      row !== undefined && row.ownerId === collection.registeredOwnerId);
    const sources = candidates.length ? await this.sources([...new Set(candidates.map((row) => row.sourceId))]) : [];
    const byId = new Map(sources.map((source) => [String(source._id), source]));
    const obsolete = candidates.filter((row) => {
      const source = byId.get(row.sourceId);
      if (!source) return true;
      // Unknown/mismatched metadata is not deletion authority.
      if (String(source.ownerId) !== row.ownerId || (source.projectId ? `project:${source.projectId}` : 'global') !== row.scope) return false;
      if (source.status === 'ready') return source.collectionId !== collection.id || source.indexingGeneration !== row.generation;
      if (source.status === 'indexing') {
        // Keep legacy unleased writes, and never infer lease expiry from a
        // local clock. A reclaimed attempt has a different immutable token.
        return Boolean(source.indexingLease?.token) && source.indexingLease?.token !== row.generation;
      }
      return source.status === 'failed' || source.status === 'queued';
    }).map((row) => row.id);
    if (obsolete.length) await this.vectors.deleteIds(collection.id, obsolete);
    this.recordOffset += rows.length - obsolete.length;
    if (rows.length < 100) { this.collections.shift(); this.recordOffset = 0; }
  }
}
