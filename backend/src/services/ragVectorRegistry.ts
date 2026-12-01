import { Schema, model } from 'mongoose';
import { ChromaCollection } from './chromaClient';

// Retained per collection (not per deleted source), so recurring cleanup can
// discover late writes without treating an unrelated or empty Mongo DB as
// authority over every similarly named collection in a Chroma server.
const schema = new Schema({
  namespaceId: { type: String, required: true, immutable: true, match: /^[a-f\d]{64}$/ },
  collectionId: { type: String, required: true, immutable: true },
  name: { type: String, required: true, immutable: true, match: /^kfive-rag-v1-[a-f\d]{32}$/ },
  ownerId: { type: Schema.Types.ObjectId, required: true, immutable: true },
}, { timestamps: true });
schema.index({ namespaceId: 1, collectionId: 1 }, { unique: true });
export const RagVectorRegistryModel = model('RagVectorRegistry', schema);

export async function registerRagVectorCollection(namespaceId: string, collection: ChromaCollection, ownerId: string): Promise<void> {
  await RagVectorRegistryModel.init();
  await RagVectorRegistryModel.updateOne({ namespaceId, collectionId: collection.id, name: collection.name, ownerId },
    { $setOnInsert: { namespaceId, collectionId: collection.id, name: collection.name, ownerId } },
    { upsert: true, runValidators: true });
}

export type RegisteredVectorCollection = ChromaCollection & { registeredOwnerId: string };

export async function registeredVectorCollections(namespaceId: string | undefined, collections: ChromaCollection[]): Promise<RegisteredVectorCollection[]> {
  if (!namespaceId || !collections.length) return [];
  const rows = await RagVectorRegistryModel.find({ namespaceId, collectionId: { $in: collections.map((row) => row.id) } })
    .select({ _id: 0, collectionId: 1, name: 1, ownerId: 1 }).limit(20).lean();
  return collections.flatMap((collection) => {
    const registration = rows.find((row) => row.collectionId === collection.id && row.name === collection.name);
    const registeredOwnerId = String(registration?.ownerId);
    return registration && /^[a-f\d]{24}$/.test(registeredOwnerId) ? [{ ...collection, registeredOwnerId }] : [];
  });
}
