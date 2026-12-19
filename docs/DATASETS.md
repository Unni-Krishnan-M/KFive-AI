# Dataset Lab

The Phase 11 Dataset Lab source slice is implemented and **Experimental**. It provides authenticated, owner-scoped CSV/JSON ingestion, deterministic tabular analysis, private downloads, and explicit derived cleaning copies in workspace or owned Project Room scope. It is not a notebook, experiment runner, benchmark system, Python environment, AI analysis path, or shared GPU job queue.

## Combined Workflow and Dataset rollout preflight — 2026-12-17

The guarded rollout now accepts `--preflight --dataset-recovery` for the staged Dataset backend. Its apply path restores its MongoDB backup into disposable storage and compares Workflow, Workflow run and Dataset collection hashes and index definitions before applying the four index migrations. Nine rollout tests passed. Read-only local kind preflight verified the image manifest, one ready backend, no autoscaler, no active jobs in six checked collections, and zero records in the three migration collections. Live backup, migration, deployment and ingress acceptance are pending the maintenance window. [Preflight report](../output/verification/dataset-recovery-rollout-20261217-preflight.json).

## Dataset quota index migration — 2026-12-17

Read-only inspection found zero Dataset records in local kind and no valid owner quota index. The new migration installed the schema index twice on disposable MongoDB without changing legacy records. It rejected duplicate occupied slots, admitted a separate owner, and refused an index build over conflicting fixture records while preserving them. The existing Workflow rollout targets the previous image and omits this migration. Before starting the Dataset candidate, the combined rollout must drain older writers, verify its backup, and apply and validate the Dataset index. [Migration evidence](../output/verification/dataset-quota-migration.json).

## Backend image verification — 2026-12-17

Built the local backend image `kfive-ai-backend:dataset-recovery-20261217`. Its packaged application passed the two-process authenticated Dataset quota race and restart, HTTP disk-full recovery, and lost-acknowledgment checks using disposable MongoDB. Only verification scripts were mounted. The full backend source regression passed 742 tests in 91 suites with local socket access. The candidate is built locally; kind deployment and ingress acceptance remain open. [Image ID and results](../output/verification/dataset-backend-image.json).

## Dataset metadata write acknowledgment — 2026-12-17

When a MongoDB insert acknowledgment is lost, the Dataset writer checks the primary for the same owner, record ID, file key and checksum. An original and a derived dataset both recovered through this lookup in disposable MongoDB. A delayed insert returned 503 before becoming visible, retained its file, and downloaded byte-for-byte once stored. The verifier injected the fault at the Mongoose collection boundary. An unresolved insert can leave an unreferenced file; reconciliation and deployed acceptance remain open. [Verification](../output/verification/dataset-write-ack.json).

## Dataset Lab archived project recovery — 2026-12-17

The same-host restore recovered an archived project, its JSON source and its cleaned derivative alongside the quota fixtures. All 103 downloads matched source checksums. The project document, Dataset records and 10 Dataset index definitions matched their pre-backup hashes. The owner could read the cleaned Unicode data, another owner could not download it, and the archived project rejected deletion and further derivation. After reactivation, the parent remained protected from deletion and a new second-generation derivative retained the original root and its immediate parent. The quota and replacement-upload checks passed again. Off-host restoration remains open. [Recovery report](../output/verification/dataset-project-restore.json).

## Dataset Lab populated backup restore — 2026-12-17

A same-host restore drill recovered 101 original CSV datasets for two owners from a compressed MongoDB dump and a separate file archive into fresh storage. All document and index hashes matched the source, including 98 legacy records and 10 index definitions. All 101 service downloads matched their stored checksums. With automatic index creation disabled, the restored database rejected a duplicate quota slot, a full owner received a quota conflict, and deleting one legacy dataset allowed a replacement upload and download. This used disposable fixtures. Derived datasets, project-linked recovery and off-host restoration remain unverified by this drill. [Restore evidence](../output/verification/dataset-backup-restore.json).

## Dataset Lab retention across API processes — 2026-12-17

Two authenticated HTTP uploads reached separate API processes with 99 legacy datasets for the same owner. Both selected the last quota slot before either MongoDB insert proceeded. One upload returned 201 and the other returned 409 with DATASET_LIMIT_REACHED. After restarting the winning process, the winning file downloaded byte-for-byte and the full owner still received 409. A second owner uploaded successfully. Deleting one legacy record through the peer admitted a replacement through the restarted process. All 101 files matched retained metadata across both owners. This check used shared disposable MongoDB and tmpfs on one host. The live kind rollout and deployment-wide resource admission remain open. [HTTP quota evidence](../output/verification/dataset-owner-quota-http-peers.json).

## Dataset Lab owner retention — 2026-12-17

With 99 legacy datasets for one owner in disposable MongoDB, two service instances passed the initial capacity check and wrote candidate files concurrently. Exactly one insert filled slot 100. The other returned DATASET_LIMIT_REACHED (409) and removed its file. A second owner could still upload. Deleting one legacy dataset allowed a replacement, and every retained record matched a file. The backend build, lint, 37 Dataset tests and the HTTP storage-pressure regression passed. The staged Workflow image predates the Dataset change. Live Dataset rollout and cross-process HTTP acceptance remain open. [Quota verification](../output/verification/dataset-owner-quota.json).

## Dataset Lab concurrent HTTP uploads and storage recovery — 2026-12-17

Two overlapping authenticated multipart uploads completed through the compiled Express route with disposable MongoDB. While both were open, a third owner received HTTP 429 with DATASET_LAB_BUSY. A later upload returned 201. On a 1 MiB filesystem, a 1,639,206-byte valid CSV returned HTTP 507, left the MongoDB record count at one, and preserved the existing file and its download contents. At the end, all four successful uploads had matching record and file counts. The backend build, lint and 37 focused Dataset tests passed, including multipart admission at exactly 5 MiB and rejection one byte over. This verifies a single API process on loopback. Multi-replica admission and production sizing remain open. [HTTP and MongoDB result](../output/verification/dataset-http-storage.json).

## Dataset Lab storage pressure — 2026-12-17

The compiled Dataset service rejected a 1,639,206-byte CSV on a disposable 1 MiB tmpfs with DATASET_STORAGE_FULL (507). The failed write left zero partial files and made zero metadata inserts. The existing file remained byte-identical, and a subsequent upload succeeded. The check used real filesystem writes and an in-memory metadata repository. HTTP and MongoDB integration under storage pressure remain open. [Measured result](../output/verification/dataset-storage-pressure.json).

## Dataset Lab JSON byte boundaries — 2026-12-16

The compiled analyzer accepted a 5 MiB UTF-8 JSON upload and round-tripped a 10 MiB derived dataset byte-for-byte. One excess input byte at either limit returned a size error. A valid 10 MiB input whose serialized output required one additional newline was rejected during encoding. The serializer now counts UTF-8 bytes as it emits rows and retains duplicate keys only when deduplication is requested. The isolated run used one CPU and 512 MiB, took 635 ms for the combined fixtures, and peaked at 164,872 KiB process RSS. These checks used the current compiled analyzer mounted read-only in the staged backend image. The staged image itself predates this source change. Concurrent HTTP uploads and filesystem pressure remain open. [JSON boundary results](../output/verification/dataset-json-bounds.json).

To repeat the JSON check on a cgroup v2 Docker host, build the analyzer from the repository root and run it with the local backend image:

```sh
npm run build:backend
docker run --rm -i --pull never --network none --read-only --cap-drop ALL \
  --security-opt no-new-privileges --cpus 1 --memory 512m --memory-swap 512m --pids-limit 64 \
  --mount "type=bind,src=$PWD/backend/dist/services/datasetAnalysis.js,dst=/app/backend/dist/services/datasetAnalysis.js,readonly" \
  kfive-ai-backend:workflow-project-admission-20261216 node - < scripts/verify-dataset-json-bounds.cjs
```

## Dataset Lab numeric CSV boundary — 2026-12-16

The compiled backend parsed and analyzed a 4,889,389-byte CSV at both supported dimension limits (10,000 rows and 100 columns). It returned all 190 expected correlations, retained 50 preview rows and rejected separate over-limit row and column fixtures with HTTP error code 413 at the parser boundary. In a disposable container limited to one CPU and 512 MiB, parsing and analysis took 4.277 seconds. Peak process RSS across fixture generation and verification was 125,132 KiB. This measures a single valid numeric CSV on this host. Concurrent HTTP uploads, JSON, filesystem pressure and production sizing remain open. [Measured result](../output/verification/dataset-analysis-bounds.json).

## Current behavior

- An upload creates an immutable original in the persistent backend uploads volume and owner/project-scoped metadata in MongoDB. Internal storage paths and generated filenames are never returned by the API.
- CSV and JSON inputs are analyzed deterministically for schema and inferred types, missing cells, duplicate rows, numeric summaries, bounded category counts, IQR outlier signals, and bounded numeric correlations.
- Analysis includes at most 50 preview rows, with each previewed string limited to 500 characters. Preview and category values are untrusted uploaded data, not verified facts.
- A derived copy is created only from explicit choices to trim strings, drop duplicate rows, drop rows containing missing values, and escape spreadsheet-formula prefixes in CSV output. Formula escaping is not accepted for JSON. Derivation never overwrites or mutates its parent, and a derived copy may be used as another source under the separate 10 MiB derived-input/output ceiling. JSON derivation preserves scalar types.
- A parent dataset with derived children cannot be deleted until those children are deleted. This makes the derivation relationship explicit and prevents dangling history.
- Originals and derived copies download only through authenticated owner-scoped endpoints as private attachments. Cross-owner and missing records use the same not-found behavior.
- Workspace lists contain only records without a project association; project lists contain only that owned project's records. The two scopes are intentionally disjoint.
- Project association is validated by the server and is immutable. Active projects allow upload, derivation, and deletion. Archived-project datasets remain readable and downloadable but cannot be created, derived, or deleted until the project is restored.

No file is sent to an AI provider. Dataset parsing and analysis run in the Node backend; no Python, shell, user code, network tool, Chroma operation, or model invocation is involved.

## Limits

- 5 MiB per uploaded CSV or JSON file.
- 10 MiB per derived input/output because serialization and CSV formula escaping can expand the 5 MiB source.
- 10,000 data rows and 100 columns.
- 16 KiB of UTF-8 data per cell.
- 50 preview rows and 500 characters per previewed string.
- Bounded category evidence and correlations; these are descriptive statistics, not causal claims or model-quality guarantees.
- At most 100 retained dataset records per owner, including originals and derived copies.

The current writer enforces the 100-record per-owner limit across workspace and projects using a unique partial MongoDB index on ownerId and quotaSlot. Legacy unslotted rows consume capacity and remain readable. For deployment, drain all older Dataset writers, back up the collection and files, install the schema-declared dataset_owner_quota_slot index, and then start the new writers. With automatic indexing disabled, provision the index explicitly. A missing or incompatible index prevents new admissions. Upload rate limiting, resource admission and project mutation leases remain process-local.

## API

All routes require JWT authentication and use the `/api/v1/datasets` prefix.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/status?projectId=...` | Report scope, availability, supported formats, and limits |
| `GET` | `/?projectId=...` | List bounded owner-scoped dataset summaries |
| `POST` | `/` | Upload and analyze one multipart CSV or JSON original |
| `GET` | `/:id` | Read one owner-scoped analysis and bounded preview |
| `GET` | `/:id/download` | Download the immutable original or derived copy as a private attachment |
| `POST` | `/:id/derive` | Create a new derived copy using only the explicit supported cleaning choices |
| `DELETE` | `/:id` | Delete an eligible dataset and its private file; reject parents with children and archived-project records |

## Security, storage, and privacy

Dataset content is untrusted. File/media/UTF-8/schema checks and byte, row, column, cell, preview, admission, and rate limits reduce malformed-input and denial-of-service risk, but parsing still occurs in the backend process. A timeout cannot reliably preempt every synchronous CPU or allocation spike. Do not expose this as a production multi-tenant importer until adversarial CPU/RAM/disk measurements pass and deployment-wide admission controls exist.

CSV cells beginning with spreadsheet formula characters can execute when opened in spreadsheet software. Formula escaping is an explicit derived-copy option; it does not rewrite the immutable original and does not make arbitrary spreadsheet content safe. Prefer an escaped derived CSV for spreadsheet use, retain the warning, and treat downloads as untrusted files.

Original and derived bytes live in the persistent backend uploads volume. MongoDB retains filenames, checksums, analysis, preview values, category values, relationships, and owner/project metadata in application-readable form. Authentication and private attachment headers do not provide application-level encryption, secure erasure, malware scanning, regulated-data controls, or protection from database, filesystem, host, or backup administrators. Deletion cannot guarantee removal from snapshots or backups. Do not upload secrets or regulated datasets without deployment-appropriate encryption, access controls, backup retention, and deletion policy.

## Target-host verification

Passed on the production Compose stack on 2026-09-05:

- A real user created a Project Room, selected a local CSV in the UI, uploaded/analyzed it, and saw exact row/column/missing/duplicate evidence.
- The UI downloaded the immutable 38-byte original with the exact input SHA-256. All four transforms produced a distinct 21-byte child whose downloaded bytes were exactly `name,value\nAda,'=2+3\n`; lineage, generation, transform flags, and the unchanged parent hash were verified.
- Parent deletion was rejected while the child existed. Workspace and project lists remained disjoint before and after restarting MongoDB, backend, and frontend.
- All three downloads survived restart with exact byte counts and SHA-256 values plus private/no-store, `nosniff`, digest, and attachment headers.
- Archiving through the real project path kept reads/downloads available, made current UI controls read-only even when initial page context was stale, and returned `PROJECT_ARCHIVED` for direct upload/derive/delete attempts. Restore re-enabled deletion.
- A second real user saw an empty workspace list, received `PROJECT_NOT_FOUND` for forged project status/list requests, and received `DATASET_NOT_FOUND` for direct detail/download/derive/delete attempts against all three first-user records.
- UI cleanup deleted child, parent, and workspace records in dependency order; all detail/download rechecks returned `404`, both lists returned zero, and the temporary project was deleted. The shared confirmation component's accessible dialog name, modal state, and description linkage were then browser-verified.

Still required before production certification:

- Browser-upload the JSON path and exercise preview truncation plus each transform independently.
- Exercise malformed UTF-8, malformed/ragged CSV, unsafe JSON shapes/keys, hostile formulas, exact byte/row/column/cell limits, admission/rate limits, owner quota, disk-full behavior, partial-write cleanup, filesystem containment, and hostile CPU/RAM behavior on the target host.
- Add deployment-wide admission/quota coordination and prove multi-replica behavior.

Dataset experiments, target selection, ML task recommendations, train/test helpers, model training, Python transformations, arbitrary cleaning expressions, joins, charts, AI-generated analysis, and a durable shared GPU queue remain **Planned**. Notebook execution is a separate Experimental opt-in slice and does not execute Dataset Lab files.
