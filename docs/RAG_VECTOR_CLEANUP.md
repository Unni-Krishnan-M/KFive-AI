# Knowledge vector cleanup

Set `RAG_VECTOR_CLEANUP_ENABLED=true` to run the opt-in cleanup worker in the API process. `CHROMA_URL` is required. The flag is available in native configuration, development/production Compose, and the Kubernetes ConfigMap; templates default to false. Live acceptance currently covers the native API topology, not deployment of the worker in Kubernetes or a remote host.

The worker reads at most 20 collection descriptors and 100 vector metadata records per operation, with one operation in flight and a five-second interval. It requests no documents or embeddings. It deletes exact bounded IDs only after checking the canonical source records in MongoDB. Another replica can scan concurrently because the delete decisions concern immutable source/generation IDs and the deletions are idempotent.

It preserves the published generation of ready sources and the current generation of leased indexing sources. It also preserves legacy indexing sources without a lease. It does not use the local clock to decide whether a writer expired. Queued retry attempts and failed attempts cannot publish their old generation; obsolete generations and vectors whose source no longer exists can be removed. Each vector must match the registered collection owner, even if its source no longer exists. Unknown metadata, mismatched owner/scope metadata, malformed pages, unregistered collections, and database failures do not authorize deletion.

Every complete pass starts again at the beginning. This permits cleanup of an abandoned remote write that arrives after the source was deleted, without retaining a tombstone for every source or assuming that an HTTP timeout cancelled the remote write. Offset paging under concurrent changes can defer a record to a later pass. Cleanup is eventual: no fixed latency or sustained-ingestion capacity guarantee is claimed. One unavailable collection does not stop scans of the remaining collections.

## Collection registration and older data

Before writing vectors, the application records the collection ID/name/owner in MongoDB, bound to a hash of the canonical Chroma endpoint, tenant, and database. This small collection-level registration remains after source deletion so future scans can still find late writes. It contains no source text. An empty or unrelated Mongo database therefore has no registrations authorizing cleanup of similarly named Chroma collections. Changing a Chroma endpoint or namespace requires verified enrollment for the new binding.

Older collections can be enrolled from stored source metadata after the new application schema has initialized its unique registry index. Supply the intended `MONGODB_URL` and `CHROMA_URL` through the approved environment:

```sh
node scripts/migrations/20261122-rag-vector-registry.cjs
node scripts/migrations/20261122-rag-vector-registry.cjs --apply
```

The first command is read-only inspection. The second inserts only registry records, in bounded source pages, after matching collection ID, name, and expected metadata in both stores. Neither command alters source records or vectors. Repeating enrollment is idempotent; mismatched/missing collection identities are counted and skipped. This is a data-only migration; the application schema supplies the additive registry index separately.

Collections with neither a registration nor a surviving source record cannot be safely enrolled automatically. They require operator reconciliation of the intended datastore pair. Legacy unleased sources still marked indexing are also preserved until their writers have been drained and their state reconciled. Keep API workers stopped during datastore restore or replacement, and restore the matched MongoDB/Chroma state before enabling cleanup. Rollback disables the flag and retains the additive registration records/index; it does not undo vector deletions.

## Legacy synchronous indexing reconciliation

`scripts/migrations/20261122-rag-legacy-indexing.cjs` provides an explicit maintenance path for records left indexing by old synchronous writers. It does not infer abandonment from age and is never run automatically. Stop **all** old API/indexing writers and keep them stopped through inspection and application. The `--writers-stopped` switch is an operator attestation, not a distributed lock or automatic process check. A resumed old writer can otherwise overwrite the failed status.

With the intended `MONGODB_URL` supplied through the approved environment, inspect one owner's records into a private file:

```sh
umask 077
node scripts/migrations/20261122-rag-legacy-indexing.cjs --owner=OWNER_OBJECT_ID > /tmp/rag-legacy-review.json
```

Replace `OWNER_OBJECT_ID` with the actual 24-character ID. Inspection returns at most 100 records, with only source IDs, content hashes, timestamps, and the owner/database binding. It includes no source names or text. Review the exact records and remove any entries that should remain untouched. A non-null `nextAfter` supports another bounded inspection using `--after=SOURCE_OBJECT_ID`; review and apply each page separately. Enroll matching older collections before resuming cleanup if their registration is absent.

```sh
node scripts/migrations/20261122-rag-legacy-indexing.cjs --apply --writers-stopped --manifest=/tmp/rag-legacy-review.json
```

Application validates the entire manifest first, then uses individual conditional updates matching ID, owner, content hash, timestamp, indexing status, and absence of lease/generation/publication metadata. Changed or already processed rows are skipped. Only status, the fixed ingestion error code, and the modification timestamp change. Existing source metadata and private snapshots are retained; the migration neither accesses Chroma nor deletes records. It does not reconstruct missing input or automatically retry an old upload. Owners can subsequently remove a failed source and upload its original again using normal application controls.

This is a forward-only data migration: there is no automatic rollback to an unfenced indexing state. A partially completed invocation can be inspected and safely repeated using the same manifest. Once normal cleanup resumes, failed-source vectors can be deleted under its registration checks; changing status back would not restore those vectors. Take the normal matched-datastore backup before maintenance. The tool has passed isolated real-Mongo acceptance, including 100-record paging, concurrent-state changes, idempotence, and content preservation. No existing application database has been reconciled by that test. See [quota and migration acceptance](../output/verification/rag-quota-live.json).

## Acceptance

`npm run verify:rag-recovery` requires the documented local models, Docker, Chrome, and an installed Playwright module path. It uses isolated datastores and the compiled production API. The checks include cleanup of 100 obsolete vectors, preservation of published/leased/legacy active vectors, deletion followed by a late write, namespace mismatch protection, and source-backed enrollment. Existing crash/retry/browser/quota/restart checks remain in the same run.

See [the live report](../output/verification/rag-recovery-live.json). Full platform acceptance remains broader than this local maintenance path.

## Read-only orphan collection inventory

After building the backend, run `node scripts/migrations/20261210-rag-orphan-inventory.cjs` with the approved MongoDB and Chroma environment. `--offset=N` inspects another page; no apply mode exists. Each invocation reads at most 20 collection descriptors and two bounded reference lookups per KFive-shaped collection. It reads neither vector metadata, documents nor embeddings, and writes no registry/source/vector records. Output includes only collection IDs/names, the database name, hashed Chroma namespace, reference booleans and classification. Store the output in a private review file.

`unreferenced-review-required` means no source or same-namespace registry reference was found by collection ID or name, and collection metadata has the expected format. It is **not** proof of ownership, abandonment, or permission to delete/enroll. Mismatched metadata is explicitly flagged. Existing references are reported conservatively without claiming they are internally consistent. Unrelated names are counted without being disclosed. Database failures abort inspection instead of turning failures into orphan classifications.

Follow `nextOffset` while non-null. A full page at the offset bound reports `paginationLimitReached=true`; this is an incomplete inventory, not an end-of-data claim. Offset pagination under concurrent changes is not a snapshot: repeated passes or a stopped-writer maintenance window are required for a stable review. Historical enrollment still requires an explicit, independently verified datastore/owner reconciliation workflow. The live December 10 selected datastore pair contained zero collections; synthetic contract tests cover candidate/reference/mismatch/paging/error paths, not populated live orphan enrollment.


## Reviewed historical orphan enrollment

`scripts/migrations/20261210-rag-orphan-enrollment.cjs` is an explicit maintenance tool for collections with no surviving source references. It is not run by inventory or application startup. Independently establish the intended MongoDB/Chroma pair and owner, take matched backups, and stop **all writers and cleanup workers** throughout review and application. The switches below are operator attestations, not locks or automatic process checks. Database name and Chroma namespace binding do not prove Mongo server identity.

Create a private JSON profile containing `ownerId` (existing Mongo user ObjectId string), `provider`, `model`, `dimension` (integer), and `collectionId`. Use the actual original embedding profile; the tool derives its canonical collection name. Deleted owners, mixed ownership, surviving source references, unexpected metadata, duplicate identities and collections over 10,000 vectors are refused. Such cases remain manual reconciliation work.

With the compiled backend available and approved `MONGODB_URL`/`CHROMA_URL` supplied:

```sh
umask 077
node scripts/migrations/20261210-rag-orphan-enrollment.cjs --manifest=/tmp/rag-orphan-profile.json > /tmp/rag-orphan-review.json
```

Review the output before applying it. It contains the explicit profile, database/namespace binding, vector count and digest of validated vector identities, ownership, scope and generation. It contains no source text or source names. Reads request metadata only, in pages of 100; the collection must fit the 10,000-record bound. Inspection performs no writes.

```sh
node scripts/migrations/20261210-rag-orphan-enrollment.cjs --apply --writers-stopped --pair-confirmed --manifest=/tmp/rag-orphan-review.json
```

Application requires the existing unique registry index, repeats the complete review and refuses changes or registry identity/name conflicts. It inserts only the namespace/collection/name/owner registration. Reapplication is idempotent. It neither changes sources nor deletes vectors, but **the registration authorizes future cleanup of orphan vectors once cleanup resumes**. Keep cleanup disabled until the maintenance result is accepted. On an uncertain failure, inspect registry state before retrying. Rollback keeps cleanup disabled and retains the additive registry record; it cannot restore subsequent vector deletions. Restore the matched backup if deleted data must be recovered.

Seven contract tests cover identity/idempotence, binding and attestation rejection, ownership/source guards, post-review changes, conflicts, paging bounds and datastore failures. Isolated real MongoDB 7 / Chroma 0.4.24 acceptance also passes with 101 vectors: two-page review, refusal paths, idempotent registration and exact document/embedding/metadata preservation. See [live enrollment evidence](../output/verification/rag-orphan-enrollment-live.json). Reproduce with `node scripts/verify-rag-orphan-enrollment-live.cjs --allow-live-test` after building the backend, using the installed local Docker images. The verifier creates and removes only labeled isolated containers/network and checks Docker volume inventory preservation. No existing application collection has been enrolled; production historical reconciliation and maintenance coordination remain operator work.


The same isolated verifier also runs the freshly compiled production cleanup implementation using its real Mongo registry/source queries. Before enrollment it preserves all 101 vectors. Following enrollment it removes exactly 100 orphan vectors while preserving a published source vector, foreign-owner and malformed vectors, and an unregistered collection. Repeated sweeps remove a subsequently deleted source's vector and a late orphan write. Source/registry records and the protected control data remain intact. This integration acceptance does not enable cleanup in Kubernetes or reconcile existing historical application collections.
