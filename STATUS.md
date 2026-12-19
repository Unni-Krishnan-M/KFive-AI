# KFive AI Status

## Notebook heartbeat during stale recovery — 2026-12-19

Recovery now rechecks heartbeat expiry in the same MongoDB update that interrupts a run. Of three stale candidates, two renewed between selection and update, including one older record without a heartbeat. Both retained their running status and owner slot. The expired run was interrupted exactly once and a repeat scan changed zero records. Build, lint and eight Notebook run service tests passed. The drill used disposable MongoDB and no running kernel. [Verification](output/verification/notebook-heartbeat-race.json).

## Notebook cancellation during finalization — 2026-12-19

In disposable MongoDB, the API recorded cancellation after the worker read a verifying run and before the worker attempted completion or interruption. Both interleavings ended with one cancelled event, no executed notebook or error, and the owner slot released. The fallback update requires the matching worker, active slot and cancellation revision. Backend build, lint and ten worker tests passed. This checks persisted state transitions; executing-kernel takeover remains open. [MongoDB result](output/verification/notebook-cancel-race.json).

## Notebook queue startup gate — 2026-12-19

The BullMQ Notebook worker starts consuming only after Redis confirms ownership during readiness publication. A queued fixture stayed waiting when the startup heartbeat was held, the lease changed hands, and the old worker failed its readiness check. The successor token survived. The separate expiry and stale-resume checks passed again. A Redis client emitted a connection-closed diagnostic during shutdown. The backend build and lint passed. The test used a controlled canary and did not execute notebook cells. [Verification](output/verification/notebook-startup-queue-gate.json).

## Notebook worker Redis takeover — 2026-12-18

In a disposable Redis/BullMQ run, a healthy Notebook worker excluded a second process. Suspending the owner past its lease expiry allowed a successor to start. The resumed process reported lost authority and the successor retained its lease and heartbeat. Graceful successor shutdown removed both keys. Readiness publication now checks ownership atomically in Redis. The run used a controlled startup canary and no queued jobs. A Redis client emitted a connection-closed diagnostic during shutdown. In-flight notebook takeover and enforcing-host execution remain open. [Takeover result](output/verification/notebook-redis-takeover.json).

## Notebook worker lease-loss handling — 2026-12-18

Startup cleanup and canary execution now receive the worker's cancellation signal. Once the worker observes lease loss, cleanup checks that signal before each subsequent container removal. If shutdown or lease loss arrives while a run claim is pending, the worker records an interruption before launching the executor. The backend build, lint and 23 focused worker/executor tests passed. The regressions use simulated lease loss and Docker operations. Live Redis expiry and two-worker takeover remain open.

## Notebook effective AppArmor check — 2026-12-18

When AppArmor is required, the broker now checks the executing process profile in both the runtime and verifier containers before transferring input. It requires docker-default in enforce mode. The backend build, lint and all 12 focused executor tests passed, including rejection of complain mode, an unconfined process and a different enforcing profile. The live broker canary stopped at profile inspection on this host and confirmed container cleanup. Execution through both stages on an enforcing host remains unverified. The previously staged backend image predates this source change.

## Notebook real-kernel verification — 2026-12-18

The locked runtime image executed two Python cells with shared state and produced the expected stdout value 42. The real-kernel transfer and verifier test also passed. These two tests used a disposable container with a read-only root, dropped capabilities and private temporary storage. The process reported an AppArmor profile in complain mode. The broker canary with AppArmor required failed at runtime input preload and verified exact container cleanup. Its success assertion now requires the expected cell, execution count and stdout content. Enforcing-mode runtime and verifier execution through the broker remains open.

## Candidate-specific ingress acceptance — 2026-12-18

The candidate ingress verifier checks the running backend tag and digest before registering fixtures. On the current cluster it stopped before registration because workflow-utf8-20261211 is still deployed. The identity check accepted the previously tested candidate Pod and rejected a mismatched digest. After rollout, the verifier also requires the original and derived records to occupy private MongoDB quota slots zero and one. Those post-rollout assertions remain unexecuted. [Latest candidate attempt](output/verification/dataset-candidate-kind-ingress.json).

## Dataset HTTPS baseline — 2026-12-18

The deployed workflow-utf8-20261211 backend accepted a multipart JSON upload through local kind HTTPS and returned the exact original bytes and SHA-256 digest. Its derived download contained the expected cleaned Unicode value. A second owner received 404 and deleting the parent with a child returned 409. Both fixture accounts and their datasets were removed. PVC and Secret identities matched before and after. The staged backend still needs its own post-rollout ingress check. [Baseline report](output/verification/dataset-kind-ingress-baseline-20261218.json).

## Dataset candidate on Kubernetes — 2026-12-17

The staged backend image passed all three Dataset checks in a disposable kind Pod with loopback MongoDB and per-check memory-backed storage. Authenticated requests verified the owner quota across two API processes, restart recovery, concurrent upload limits, and disk-full handling. The driver-boundary fault check verified downloads after lost acknowledgments. The fixture namespace was removed. Live Deployment, ingress and PVC acceptance remain pending. [Pod evidence](output/verification/dataset-kind-pod.json).

## Conditional backend restart — 2026-12-17

The rollout now changes the backend image and resumes one replica in a single Kubernetes JSON Patch after migration. It checks the Deployment UID, expected spec generation after drain, zero replicas, container name and previous image. All eleven rollout tests passed, including a simulated spec change after migration. A kind server dry-run accepted a conditional image and replica update against the current spec and rejected the same request with a stale generation. The live Deployment remained at generation 29 with one ready replica on workflow-utf8-20261211. The maintenance window and live acceptance are pending.

## Rollout drain preconditions — 2026-12-17

The initial scale-down requires the one replica and Deployment resource version observed at preflight. A server dry-run at the existing replica count accepted the current version and rejected a stale version. Kind reported one ready replica on workflow-utf8-20261211 afterward. All ten rollout tests passed, including the conflict path that exits before backup or migration. The live rollout remains pending the maintenance window.

## Combined Workflow and Dataset rollout preflight — 2026-12-17

The guarded rollout now accepts `--preflight --dataset-recovery` for the staged Dataset backend. Its apply path restores its MongoDB backup into disposable storage and compares Workflow, Workflow run and Dataset collection hashes and index definitions before applying the four index migrations. Nine rollout tests passed. Read-only local kind preflight verified the image manifest, one ready backend, no autoscaler, no active jobs in six checked collections, and zero records in the three migration collections. Live backup, migration, deployment and ingress acceptance are pending the maintenance window. [Preflight report](output/verification/dataset-recovery-rollout-20261217-preflight.json).

## Dataset quota index migration — 2026-12-17

Read-only inspection found zero Dataset records in local kind and no valid owner quota index. The new migration installed the schema index twice on disposable MongoDB without changing legacy records. It rejected duplicate occupied slots, admitted a separate owner, and refused an index build over conflicting fixture records while preserving them. The existing Workflow rollout targets the previous image and omits this migration. Before starting the Dataset candidate, the combined rollout must drain older writers, verify its backup, and apply and validate the Dataset index. [Migration evidence](output/verification/dataset-quota-migration.json).

## Backend candidate staged on kind — 2026-12-17

The kind node now has the verified Dataset backend candidate. Both the linux/amd64 manifest and the CRI config digest match the local export. The live backend still runs one ready replica of workflow-utf8-20261211. The image is available for the maintenance window; migration and live acceptance are pending. [Node evidence](output/verification/dataset-backend-kind-stage.json).

## Backend image verification — 2026-12-17

Built the local backend image `kfive-ai-backend:dataset-recovery-20261217`. Its packaged application passed the two-process authenticated Dataset quota race and restart, HTTP disk-full recovery, and lost-acknowledgment checks using disposable MongoDB. Only verification scripts were mounted. The full backend source regression passed 742 tests in 91 suites with local socket access. The candidate is built locally; kind deployment and ingress acceptance remain open. [Image ID and results](output/verification/dataset-backend-image.json).

## Dataset metadata write acknowledgment — 2026-12-17

When a MongoDB insert acknowledgment is lost, the Dataset writer checks the primary for the same owner, record ID, file key and checksum. An original and a derived dataset both recovered through this lookup in disposable MongoDB. A delayed insert returned 503 before becoming visible, retained its file, and downloaded byte-for-byte once stored. The verifier injected the fault at the Mongoose collection boundary. An unresolved insert can leave an unreferenced file; reconciliation and deployed acceptance remain open. [Verification](output/verification/dataset-write-ack.json).

## Dataset Lab archived project recovery — 2026-12-17

The same-host restore recovered an archived project, its JSON source and its cleaned derivative alongside the quota fixtures. All 103 downloads matched source checksums. The project document, Dataset records and 10 Dataset index definitions matched their pre-backup hashes. The owner could read the cleaned Unicode data, another owner could not download it, and the archived project rejected deletion and further derivation. After reactivation, the parent remained protected from deletion and a new second-generation derivative retained the original root and its immediate parent. The quota and replacement-upload checks passed again. Off-host restoration remains open. [Recovery report](output/verification/dataset-project-restore.json).

## Dataset Lab populated backup restore — 2026-12-17

A same-host restore drill recovered 101 original CSV datasets for two owners from a compressed MongoDB dump and a separate file archive into fresh storage. All document and index hashes matched the source, including 98 legacy records and 10 index definitions. All 101 service downloads matched their stored checksums. With automatic index creation disabled, the restored database rejected a duplicate quota slot, a full owner received a quota conflict, and deleting one legacy dataset allowed a replacement upload and download. This used disposable fixtures. Derived datasets, project-linked recovery and off-host restoration remain unverified by this drill. [Restore evidence](output/verification/dataset-backup-restore.json).

## Dataset Lab retention across API processes — 2026-12-17

Two authenticated HTTP uploads reached separate API processes with 99 legacy datasets for the same owner. Both selected the last quota slot before either MongoDB insert proceeded. One upload returned 201 and the other returned 409 with DATASET_LIMIT_REACHED. After restarting the winning process, the winning file downloaded byte-for-byte and the full owner still received 409. A second owner uploaded successfully. Deleting one legacy record through the peer admitted a replacement through the restarted process. All 101 files matched retained metadata across both owners. This check used shared disposable MongoDB and tmpfs on one host. The live kind rollout and deployment-wide resource admission remain open. [HTTP quota evidence](output/verification/dataset-owner-quota-http-peers.json).

## Dataset Lab owner retention — 2026-12-17

With 99 legacy datasets for one owner in disposable MongoDB, two service instances passed the initial capacity check and wrote candidate files concurrently. Exactly one insert filled slot 100. The other returned DATASET_LIMIT_REACHED (409) and removed its file. A second owner could still upload. Deleting one legacy dataset allowed a replacement, and every retained record matched a file. The backend build, lint, 37 Dataset tests and the HTTP storage-pressure regression passed. The staged Workflow image predates the Dataset change. Live Dataset rollout and cross-process HTTP acceptance remain open. [Quota verification](output/verification/dataset-owner-quota.json).

## Dataset Lab concurrent HTTP uploads and storage recovery — 2026-12-17

Two overlapping authenticated multipart uploads completed through the compiled Express route with disposable MongoDB. While both were open, a third owner received HTTP 429 with DATASET_LAB_BUSY. A later upload returned 201. On a 1 MiB filesystem, a 1,639,206-byte valid CSV returned HTTP 507, left the MongoDB record count at one, and preserved the existing file and its download contents. At the end, all four successful uploads had matching record and file counts. The backend build, lint and 37 focused Dataset tests passed, including multipart admission at exactly 5 MiB and rejection one byte over. This verifies a single API process on loopback. Multi-replica admission and production sizing remain open. [HTTP and MongoDB result](output/verification/dataset-http-storage.json).

## Dataset Lab storage pressure — 2026-12-17

The compiled Dataset service rejected a 1,639,206-byte CSV on a disposable 1 MiB tmpfs with DATASET_STORAGE_FULL (507). The failed write left zero partial files and made zero metadata inserts. The existing file remained byte-identical, and a subsequent upload succeeded. The check used real filesystem writes and an in-memory metadata repository. HTTP and MongoDB integration under storage pressure remain open. [Measured result](output/verification/dataset-storage-pressure.json).

## Dataset Lab JSON byte boundaries — 2026-12-16

The compiled analyzer accepted a 5 MiB UTF-8 JSON upload and round-tripped a 10 MiB derived dataset byte-for-byte. One excess input byte at either limit returned a size error. A valid 10 MiB input whose serialized output required one additional newline was rejected during encoding. The serializer now counts UTF-8 bytes as it emits rows and retains duplicate keys only when deduplication is requested. The isolated run used one CPU and 512 MiB, took 635 ms for the combined fixtures, and peaked at 164,872 KiB process RSS. These checks used the current compiled analyzer mounted read-only in the staged backend image. The staged image itself predates this source change. Concurrent HTTP uploads and filesystem pressure remain open. [JSON boundary results](output/verification/dataset-json-bounds.json).

## Dataset Lab numeric CSV boundary — 2026-12-16

The compiled backend parsed and analyzed a 4,889,389-byte CSV at both supported dimension limits (10,000 rows and 100 columns). It returned all 190 expected correlations, retained 50 preview rows and rejected separate over-limit row and column fixtures with HTTP error code 413 at the parser boundary. In a disposable container limited to one CPU and 512 MiB, parsing and analysis took 4.277 seconds. Peak process RSS across fixture generation and verification was 125,132 KiB. This measures a single valid numeric CSV on this host. Concurrent HTTP uploads, JSON, filesystem pressure and production sizing remain open. [Measured result](output/verification/dataset-analysis-bounds.json).

## Workflow rollout preflight — 2026-12-16

The kind node has the new backend image. Its linux/amd64 manifest matches the local build. The current backend had one ready replica, no autoscaler and zero active jobs in the checked collections. All eight rollout script tests passed, including recovery from a failed restore before migration. The rollout now restores its own backup into disposable MongoDB and checks Workflow document hashes and index definitions before changing the live database. If the drill fails before migration begins, the script checks the deployment identity and restores the previous replica. The older rollout archive also passed a separate live restore drill. The maintenance window and live acceptance remain pending. [Preflight evidence](output/verification/workflow-project-admission-rollout-20261216-preflight.json).

## Project archive and Workflow run admission — 2026-12-16

Two authenticated APIs verified both orderings. Archiving a project after initial validation and before run admission rejected the run, made zero provider calls and left no history. After restoration, an admission that won before a subsequent archive completed once and remained readable. Backend build, lint and all 740 tests passed. The local backend image `workflow-project-admission-20261216` was built. Its rollout and deployment acceptance remain open. [Verification](output/verification/workflow-definition-races-live.json).

## Workflow definition changes during run admission — 2026-12-16

Two authenticated API processes exercised both orderings of definition deletion and run admission. Deletion winning left no history and made zero provider calls. Admission winning preserved the definition and its history until the terminal run was explicitly removed. A stale edit received a conflict, and a fresh run used the edited revision. Recovery preserved fresh unpublished records and removed aged fixtures. Neither a resumed writer nor a restarted process could recreate a removed run. The verifier removed its disposable resources and checked the Docker volume inventory. [Two-API evidence](output/verification/workflow-definition-races-live.json).

The backend build, lint and all 740 tests across 91 suites passed. The populated restore retained the private admission version. Local kind still runs one ready replica of `workflow-utf8-20261211`. Project archive coordination and rollout to local kind remain open.

## Workflow coordination and populated restore — 2026-12-12

Two independent API processes connected to one isolated MongoDB instance and a local HTTP provider. Exactly one same-owner request reached the provider. A second owner completed a run independently. Cancellation through the peer kept the owner's active slot occupied until the executor closed its stream and recorded the cancellation. A peer restart preserved a healthy lease. After a suspended executor's lease expired, recovery marked its run interrupted once and admitted a new run. When the old executor resumed, its buffered provider output reached neither the client nor stored history. [Two-API evidence](output/verification/workflow-two-api-live.json).

A MongoDB dump of three synthetic definitions and three runs restored into a fresh, network-isolated database. Both collection BSON hashes and all 16 index specifications matched. The restored data included two owners, a prior definition revision, ordered history, Unicode output and records predating quota slots. Both quota indexes rejected duplicate slots. The active-owner index enforced exclusion during cancellation and allowed reuse after terminalization. Both disposable containers were removed. [Populated restore evidence](output/verification/workflow-populated-backup-restore.json).

The current source passed the backend build, lint and all 729 tests across 91 suites. Both owner quota regressions passed, including refusal to install the active-owner index over overlapping legacy runs. The provider fixture passed at exactly 262,144 bytes, on one-byte overflow, and at the 30-second deadline. [Definition quota](output/verification/workflow-quota-live.json) · [Run quota and migration](output/verification/workflow-run-quota-live.json) · [Provider limits](output/verification/workflow-provider-limits-live.json).

Kind still runs one replica of `workflow-utf8-20261211`. Next, coordinate definition deletion with run admission across API processes and verify both orderings. Project archive coordination and live rollout of the new active-owner index and writer remain open. [Workflow lifecycle and rollout](docs/WORKFLOWS.md).

## Workflow quota boundaries, project execution and restore — 2026-12-11

From 99 saved definitions, three concurrent HTTPS requests filled the last slot and returned two quota conflicts. At 499 seeded terminal runs, a local Phi3 run completed and brought history to 500. Two further attempts each received a single SSE quota error. Deleting one terminal run allowed a replacement to complete. Ten pages of 50 summaries returned the exact 500 expected IDs without duplicates. Page 11 returned HTTP 400. [Quota boundary evidence](output/verification/workflow-quota-boundaries-kind-live.json).

A project owner streamed Phi3 output, retrieved the same result from history, archived the project during a second run and cancelled that run. A second owner could neither read nor cancel it. Archive guards rejected edits, new execution and deletion. The verifier restored and deleted the fixture project. Both acceptance runs removed their test accounts and preserved PVC and Secret identities. The successful execution used a loaded model after an earlier attempt exceeded the deployed 30-second deadline. [Project evidence](output/verification/workflow-project-kind-live.json).

The pre-migration MongoDB archive restored into an isolated, disposable container. All 16 collections validated, and both Workflow collections matched the recorded hashes and their original 5 definition and 8 run indexes. The archive contained zero documents, so populated-data recovery remains open. [Restore evidence](output/verification/workflow-backup-restore-20261211.json).

The current backend source also passed the 30-second deadline and 256 KiB output checks against an isolated HTTP provider fixture and real MongoDB. The NDJSON parser now preserves UTF-8 characters split across network reads. At exactly 262,144 bytes the stream matched stored output. One extra byte produced `WORKFLOW_OUTPUT_LIMIT`. The timeout retained the partial output, both failures closed the upstream connection, and the next run succeeded. The backend builds with the pinned Mongoose 9.13.4 dependency after correcting record ID, query and schema types. Backend lint and all 717 tests across 90 suites passed. The local kind rollout replaced the Mongoose 8.24.7 backend with `workflow-utf8-20261211` running 9.13.4. The runtime image matched the built manifest. All 16 collection counts, both Workflow index inventories and seven PVC/Secret identities matched before and after rollout. Both HTTPS acceptance runs passed again on the new image. The production dependency audit returned three moderate findings and zero high or critical findings. [Rollout evidence](output/verification/workflow-utf8-kind-rollout.json). [Runtime limits](output/verification/workflow-provider-limits-live.json).

## Workflow quotas deployed to local kind — 2026-12-11

The local kind backend now runs `workflow-quota-20261211` with both unique owner/slot indexes. The rollout drained the old writer, backed up MongoDB and created the indexes. Its final image check failed because Kubernetes reported the OCI index digest. A read-only postcheck traced that index to the built amd64 manifest and config, confirmed the backend was Ready, and verified the indexes and the identities of the Deployment, PVCs and Secrets. Both Workflow collections contained zero records before and after migration. The backup passed checksum and decompression checks. The subsequent restore drill is recorded above. [Rollout](output/verification/workflow-quota-rollout-20261211.json) · [Postcheck](output/verification/workflow-quota-rollout-postcheck-20261211.json).

Through the deployed HTTPS API, a user created, listed and read a definition. MongoDB assigned slot 0, which the API omitted from its responses. A second user received 404 on read and delete. Owner deletion released the slot, and the verifier removed both test accounts. The production backend dependency audit reported three moderate findings and zero high or critical findings. [Authenticated API result](output/verification/workflow-quota-kind-live-20261211.json).

## Workflow quota image and rollout preflight — 2026-12-11

Built backend image `kfive-ai-backend:workflow-quota-20261211`: platform manifest `sha256:dc51514763e317ff5688f1f0a2d2b6fda4692e47ca2f7846828732e788e806b6`, config `sha256:c6681973d761e5d7d2196890e8cdc1ac6cf22c054463f1839e934262645b0c7f`. All 716 backend tests across 90 suites pass with required socket/process permissions. The first sandboxed run failed 34 tests due to socket/isolation restrictions; the permitted rerun passed completely.

Read-only live preflight found both Workflow collections empty, their quota indexes absent, and no active work in checked Workflow/Agent/Benchmark/Notebook/Code/RAG collections. Existing backend remains Ready on security-20261201. Prepared `scripts/rollout-kind-workflow-quota.cjs` to verify imported platform identity, stop and drain the old backend, save a private Mongo backup, apply both additive indexes, verify unchanged Workflow hashes, restore one new backend replica, and check runtime plus PVC/Secret/Deployment identities. The rollout script has not been applied; its successful live execution is not claimed.

The build's full installed dependency graph reported 37 advisories: 1 low, 32 moderate, 2 high and 2 critical. Production-backend audit is still pending to determine runtime impact before deployment. No image import, database migration, backup or workload change has occurred. The full roadmap remains active. Preflight evidence: `output/verification/workflow-rollout-preflight-20261211.json`.

## Workflow run quota authenticated SSE acceptance — 2026-12-11

The isolated real-Mongo verifier now exercises the compiled production Workflow run routes with registered users and signed access tokens. A full 500-run owner receives exactly one SSE error event with WORKFLOW_RUN_LIMIT_REACHED; repeated attempts confirm local lease release. Missing auth returns 401, second-owner list/read/delete/create attempts return 404, and active-run deletion returns 409 without freeing capacity. History lists 50 entries with total 500 and omits private slots. API restart preserves exact terminal detail and quota enforcement. Terminal API deletion frees capacity, which is refilled through the production repository without provider execution; all 499 remaining legacy snapshots stay unchanged.

The extended run-quota acceptance passed at 04:00:48–04:00:57 UTC. The definition-quota regression also passed at 04:01:03–04:01:11 after the shared harness gained SSE handling. Both retained the independent eight-process admission, Mongo restart and fixture/volume-preservation checks. Backend build, syntax and whitespace checks pass. This verifies full-quota route behavior and terminal deletion, not successful provider execution, whole-server startup, or distributed execution coordination.

No application deployment or datastore was modified. Coordinated rollout of both enforcing indexes and new writers remains pending. Repository and Obsidian checkpoints record this boundary; the full master-platform goal remains active. Evidence: `output/verification/workflow-run-quota-live.json` and `output/verification/workflow-quota-live.json`.

## Atomic Workflow run retention quota — 2026-12-10

Added a private immutable run quota slot and separate unique owner/slot index, enforcing the 500-run retention limit at atomic insertion. Existing history reserves capacity without rewriting snapshots; only slot collisions retry. Added inspect/apply additive migration and a mandatory stopped-old-writer rollout procedure. Service handling preserves WORKFLOW_RUN_LIMIT_REACHED after a raced admission and releases the local execution lease without selecting/calling a provider.

All 56 focused Workflow tests, backend build/lint, syntax and whitespace checks pass. Real isolated Mongo acceptance with eight independent production-repository processes admitted exactly four runs into an owner with 496 legacy snapshots and rejected 28 requests. Active deletion could not free capacity; terminal deletion/reuse, independent owner capacity, unchanged legacy records and Mongo restart enforcement passed. Exact labeled fixtures were removed and Docker volume inventory was preserved.

No application deployment or datastore was changed. Authenticated run-route acceptance and coordinated rollout remain pending; execution leases/cancellation are still process-local. The master-platform goal remains active. Evidence: `output/verification/workflow-run-quota-live.json`; rollout: `docs/WORKFLOWS.md`.

## Workflow quota authenticated API acceptance — 2026-12-10

Extended isolated quota acceptance to the compiled production application with real registration, signed access tokens, authentication middleware and Workflow routes/services. At 99 definitions, four concurrent HTTP creates yielded exactly one 201 and three 409 responses with WORKFLOW_LIMIT_REACHED. Missing authentication returned 401; a second owner could neither read nor delete the first owner's definition, had an empty separate list and independent capacity. Private quota slots were absent from public create/list responses. API restart preserved the exact public definition and full-owner rejection; deletion released capacity for one replacement. All 99 legacy fixtures remained unchanged.

The full real-Mongo run passed at 06:19:58–06:20:02 UTC, including the prior eight-process admission and Mongo restart checks. The initial API test used the wrong error-envelope path; correcting the assertion to error.code resolved that verifier failure without an application change. Fixture cleanup and Docker volume preservation passed. The launcher starts production middleware/routes against isolated Mongo, without provider calls, queues or background execution, so this is definition API acceptance rather than whole-server/runtime acceptance.

No deployed image/database was modified. Coordinated rollout must still stop old writers and install/verify the index. Run retention and execution coordination remain separate open work. Evidence: `output/verification/workflow-quota-live.json`; repeat with `node scripts/verify-workflow-quota-live.cjs --allow-live-test`.

## Atomic Workflow definition quota — 2026-12-10

Replaced the production repository's unprotected workflow-definition insert with private immutable quota slots and an exact unique owner/slot index precondition. Legacy definitions reserve capacity without modification; slot and definition insert atomically, only slot collisions retry, and deletion releases capacity. Added an inspect/apply additive index migration and documented the mandatory stopped-old-writer deployment gate. The service count remains an early rejection only; the repository now provides concurrency enforcement.

All 44 focused Workflow model/service/run/route/quota tests, backend build and lint pass. Isolated real-Mongo acceptance passed eight independent production-repository processes contending for four slots: exactly four admissions and 28 rejections, unchanged 96 legacy definitions, independent owner capacity, deletion/reuse and restart enforcement. Exact fixture container/network cleanup and Docker volume preservation passed.

No deployed application database or image was changed. Authenticated API acceptance and coordinated rollout remain pending. The 500-run retention limit and execution coordination are still non-atomic/process-local; the broader master-platform goal remains active. Evidence: `output/verification/workflow-quota-live.json` and `docs/WORKFLOWS.md`.

## Historical RAG enrollment-to-cleanup acceptance — 2026-12-10

Extended the isolated enrollment verifier to use the freshly built production RagVectorCleanup with its real Mongo registry/source lookups. Before enrollment, all 101 orphan vectors remained untouched. After reviewed enrollment, cleanup removed exactly 100 orphan vectors while preserving a published source vector, foreign-owner and malformed vectors, an unregistered control collection, and source/registry records. Later source deletion and a late orphan write were both reconciled by repeated sweeps without disturbing the protected vectors or control collection.

The real MongoDB 7 / Chroma 0.4.24 acceptance passed at 06:13:26–06:13:29 UTC. Backend build, verifier syntax and whitespace checks pass. Exact labeled fixture containers/network were removed and Docker volume inventory was preserved. Only isolated synthetic fixtures were changed; application datastores were not accessed. This closes the selected enrollment-to-cleanup integration gap, not production historical reconciliation, distributed maintenance locking, Kubernetes cleanup deployment or the broader roadmap.

Evidence: `output/verification/rag-orphan-enrollment-live.json`; command: `node scripts/verify-rag-orphan-enrollment-live.cjs --allow-live-test`.

## Historical RAG orphan enrollment: isolated live acceptance — 2026-12-10

The reviewed enrollment migration passed isolated real MongoDB 7 / Chroma 0.4.24 acceptance with 101 stored vectors across two metadata pages. Missing index/attestation, wrong namespace, surviving source, changed scope and mixed ownership refused registration. Valid enrollment plus repeat application produced exactly one correctly bound registry record and preserved all documents, embeddings, metadata and the owner record. Labeled fixture containers/network were removed and the Docker volume inventory was preserved. No application datastore was accessed.

The first run exposed float32 rounding in synthetic embeddings after an intentional fixture update; exactly representable values corrected the fixture and the rerun passed. This proves isolated enrollment behavior, not reconciliation of any existing user's historical data, production maintenance locking or subsequent cleanup acceptance for this migration. Explicit matched backups, independent datastore-pair/owner review and stopped writers/cleanup remain required. The broader roadmap remains active.

Evidence: `output/verification/rag-orphan-enrollment-live.json`; reproducible command: `node scripts/verify-rag-orphan-enrollment-live.cjs --allow-live-test` (requires local Docker images, built backend and Docker/network access).

## Reviewed historical RAG orphan enrollment — 2026-12-10

Added an explicit review/apply migration for historical collections without surviving sources. It requires an existing owner and explicit embedding profile, checks canonical collection identity and every vector's ownership/identity, and binds a bounded metadata digest to the reviewed datastore namespace. Application rechecks the complete review and unique registry index, refuses conflicts, and inserts only registry identity idempotently. All writers and cleanup must stay stopped, with independent datastore-pair confirmation; CLI attestations do not supply a distributed lock or prove Mongo server identity.

Seven contract tests pass, including the 10,000-vector boundary, overflow, malformed pages, datastore failures, changed reviews, foreign ownership and registry conflicts. The migration deletes no vectors, but enrollment permits later orphan cleanup. Maintenance and rollback limitations are documented in docs/RAG_VECTOR_CLEANUP.md. No existing application collections were enrolled. Populated real-Mongo/Chroma acceptance remains outstanding; the previous live inventory was empty. The master-platform goal remains active.

## Read-only historical RAG collection inventory — 2026-12-10

Added a bounded inventory command for the historical orphan reconciliation work. Each page reads at most 20 Chroma collection descriptors and checks Mongo source/namespace registry references by ID or name. It reads no documents, embeddings or vector metadata and performs no enrollment, status change or deletion. Unreferenced expected-format collections are review candidates only; references, metadata mismatches, pagination limits and database failures are handled explicitly. Offset scans are not a concurrent snapshot.

Four contract tests pass, covering candidates without cleanup authorization, reference preservation, metadata mismatch, unrelated-name redaction, bounded/duplicate/invalid pages, pagination-cap reporting and database failures. Syntax and whitespace checks pass. Read-only live inspection of the deployed matched datastore pair returned zero collections. That establishes the empty inventory path, not populated historical enrollment or deletion acceptance.

Historical collections still require an explicit verified owner/datastore reconciliation workflow before enrollment can authorize the cleanup worker. This inventory is the discovery stage; the remaining RAG and master-platform roadmap remains active.


## Kubernetes benchmark in-flight crash acceptance — 2026-12-09

Extended the HTTPS benchmark verifier with an explicit `--crash` mode. It refuses existing queued/running benchmark work, identifies the exact single Ready worker/container, and injects SIGKILL only after the disposable run emits a call-start event. It immediately reads the owned Mongo record to require an uncertain persisted in-flight call, rather than inferring that the kill occurred at the intended point.

Live acceptance passed from 14:57:49 to 14:59:13 UTC. The post-kill record showed call index 0 in flight, one call-start and zero completed calls. Normal lease/queue reconciliation reached `interrupted` with `BENCHMARK_INTERRUPTED`, without an additional call-start or completed result. The same pod's replacement container regained readiness and its restart count increased. Another worker rollout preserved the exact terminal record. Second-owner isolation passed; both exact fixture accounts and their run were removed. PVC/Secret identities remained unchanged.

Syntax and whitespace checks pass. This closes the selected same-node Kubernetes uncertain-call crash acceptance cell. It does not prove provider-side computation stopped after client death, checkpoint-resume after a completed call, cross-host failover, Redis rollback/restore, GPU measurement or the broader platform roadmap.

[Evidence](output/verification/kind-benchmark-crash-live.json)

## Reproducible benchmark setup and preflight guards — 2026-12-09

Added `--with-benchmark` and `npm run kind:up:benchmark`. The flag implies RAG/TLS, selects the benchmark overlay and waits for the worker rollout. Setup refuses to omit an existing benchmark-worker Deployment, refuses bridge replacement while the recovery timer/service is active, and verifies that the local backend image contains the worker and pod-local readiness entry points before Secret/bridge/workload changes.

Four executable shell-preflight tests pass, covering worker omission, RAG/TLS implication and early image validation, active-timer refusal, and unsupported GitOps combinations. Six TLS/manifest contracts pass. The existing TLS guard test now stubs systemctl and the worker lookup so it remains independent of the real host timer. Shell syntax and whitespace checks pass.

This validates setup logic and rendered contracts. The full setup command was not rerun against the live pinned cluster, so no new setup/upgrade acceptance or image migration is claimed. Existing worker execution/isolation acceptance remains recorded separately. Full host reboot, in-flight worker crash, remote failover and the broader platform roadmap remain open.

[Evidence](output/verification/kind-benchmark-setup-20261209.md)

## Kubernetes benchmark worker execution and isolation — 2026-12-09

Added the opt-in `k8s/local-benchmark` overlay and deployed a separate benchmark worker with pod-local readiness. It receives only MongoDB/Redis credential keys, no API signing secrets, no Service/HTTP port, no application PVCs or importer socket, and a read-only Ollama socket. Explicit policies allow datastore traffic; live positive-control probes verify Mongo/Redis access and Chroma/API denial. The corrected API positive control uses the permitted frontend path, since backend-to-backend Service traffic is denied by the existing policy.

The worker image `kfive-ai-backend:benchmark-worker-20261208` was built and imported with manifest `sha256:5fcafba9ad947d9bccf1f10cfe36cbf4e1f511705dc6a99d970b542090a8b832` and config `sha256:f1366729b5d77621a0c23d1187cfde2399e285ab9d28d9d1e2d4babf9fef55d3`. The December 8 guarded rollout added only the worker and three policies, verified the runtime digest and preserved PVC/Secret identities. The API/importer images remain on their prior security build.

December 9 authenticated HTTPS acceptance passed all six real Phi3 benchmark calls through the queue worker. A second owner could not list/read/stream/cancel/delete the run. Worker restart regained readiness and preserved the exact completed record. Both fixture accounts and their runs were removed; PVC/Secret identities were unchanged.

Readiness clears prior process evidence before datastore startup, refreshes only after a successful Redis heartbeat with queue/subscriber/Mongo ready, rejects stale/future timestamps and dead processes, and cannot republish after shutdown. All 17 targeted tests and rendered-manifest checks pass; backend build/lint passed before image creation. The failure-exit fix is now deployed in this worker.

This establishes the selected single-node worker execution path, not in-flight crash recovery, GPU measurement, cross-host failover, Redis rollback/restore, distributed project coordination or full platform completion. The setup script does not yet expose a benchmark flag; inherited overlay image defaults must be explicitly selected before applying to an existing pinned deployment.

[Evidence](output/verification/kind-benchmark-worker-20261209.md)

## Benchmark worker failure exit semantics — 2026-12-08

Fixed the benchmark worker entry point so database/queue startup failures, uncaught exceptions and unhandled rejections exit with status 1 after cleanup. SIGTERM/SIGINT remain clean exits when cleanup succeeds. A fatal error arriving during an already-started graceful shutdown now preserves failure status instead of being ignored; cleanup failure also exits 1.

Regression evidence: before the fix, three failure cases incorrectly returned 0 while both normal shutdown cases passed. After the fix, both worker suites pass (12 tests), including cleanup failure and fatal-during-shutdown cases. Backend build, lint and whitespace checks pass. Tests isolate process listeners and mock datastores; they do not establish live crash recovery.

This is source-level work preparing a separate Kubernetes benchmark-worker deployment. The new entry point has not been rebuilt into the deployed image. Worker deployment/readiness, live container/provider execution, cross-host failover and the remaining master-platform requirements are still open.

[Evidence](output/verification/benchmark-worker-exit-20261208.md)

## Guarded Ollama bridge timer recovery — 2026-12-08

Added an ownership-checked bridge reconciler, guarded installer, and opt-in systemd user timer. The reconciler repaired the observed post-reboot root-owned empty socket directory, preserving node, bridge and inode identities. The installed timer leaves a healthy bridge running and automatically restored a deliberately stopped owned bridge in the final 44-second acceptance drill. Socket health, unchanged inode and unchanged Kubernetes PVC/Secret identities were verified.

Socket lifecycle/recovery/reconciler tests, syntax checks, systemd unit validation and whitespace checks pass. The first live probe raced socket startup; the bounded readiness wait was corrected and the repeated drill passed. Maintenance and disable instructions are in `docs/KUBERNETES.md`.

User lingering remains disabled: recovery is active while the user service manager runs, including after login. Pre-login recovery and full host-reboot acceptance are not proven. This does not establish model inference, remote/multi-node recovery or completion of the remaining platform roadmap.

[Evidence](output/verification/kind-bridge-timer-20261208.json)

## Patched importer HTTPS acceptance — 2026-12-08

The repository importer verifier now supports strict HTTPS via `KFIVE_KIND_TLS_CERT_FILE`, with explicit CA, hostname/SNI verification and no insecure fallback. The base HTTP overlay remains supported when no certificate is supplied; the TLS invocation is documented in `docs/KUBERNETES.md`.

Live acceptance passed on `kfive-ai-backend:security-20261201`: runtime process/socket boundary, positive-control backend reachability and importer network denial, two concurrent near-limit ZIP imports with worker sampling, three hostile archive rejections without persisted reports, second-owner isolation, importer outage/read-only access/recovery, and backend-restart persistence. Seven exact fixture identities and their reports were removed. Kubernetes PVC/Secret and existing Compose volume identities are unchanged. Syntax and whitespace checks pass.

This closes patched-image importer acceptance for this local kind deployment. Portable/multi-node isolation, broader fuzz/soak/sizing, distributed coordination and the rest of the master roadmap remain incomplete.

[Evidence](output/verification/repository-importer-security-20261208.json)

## Patched images deployed and browser accepted — recorded 2026-12-08

The December 1 rollout and browser reports were inspected on December 8 and both report PASS. Frontend, backend and repository importer were deployed as `security-20261201`; the running backend confirmed Engine.IO 6.6.13 on Node 22.23.2. The frontend manifest is `sha256:dc252a87cc8a1885fd13218f47aaee7622078ba9595e6f643bd5ec60fb03e46d`; backend/importer manifest is `sha256:f9b655904a9e041430ef70c08a8b79ee21e25b1dbe59f76b97de54b66d8d5d64`.

An initial digest-format mismatch triggered a successful frontend rollback. The corrected verifier proves the imported manifest-to-config mapping and checks the exact deployment image and reported runtime identity. The final rollout passed readiness and preserved all PVC/Secret identities. Chrome then passed HTTPS login, empty-upload rejection, real embedding ingestion, Phi3 answer/citation, owner isolation, 1440/768/375 viewport bounds, backend-restart persistence and UI deletion with no page runtime errors. Exact fixture accounts, sources, vectors and empty owned collections were cleaned up.

All seven core pods are Ready at the December 8 inspection; that is a current readiness observation, not a repeated full browser run. The browser pass is dated December 1. Visual baseline remains inconclusive, accessibility is unaudited, and service workers were blocked in that browser run. Image OS vulnerability scanning and importer acceptance on the patched image remain open. The host socket bridge required ownership-checked recovery after reboot; unattended recovery remains incomplete. The full platform roadmap remains active.

[Evidence](output/verification/kind-security-deployment-20261208.md)

## Vite/Vitest toolchain security migration — 2026-12-01

Upgraded frontend tooling to Vite 8.4.0, Vitest/coverage-v8 5.1.2, React plugin 6.3.0 and PWA plugin 2.0.0. Removed the obsolete Vite 5 peer resolution through dependency deduplication. Declared the supported Node range (22.12+ on 22.x, 24.x, or 26+) in root/frontend manifests and README. Made Node types explicit for the existing source tests and migrated the rejected object-form chunk configuration to a Rolldown chunk function.

Final full npm audit reports 18 advisories: 16 moderate, 2 low, zero high and zero critical. This supersedes the earlier full-graph security snapshot, not its production-only snapshot. Remaining advisories still require review; this is not a clean audit or a deployed-image scan.

Verification after deduplication: frontend 23 files / 164 tests, backend 86 suites / 681 tests, code-runner 30 tests, tooling regression command, all workspace lint and all three builds pass. PDF coverage on the upgraded runner also passes its existing 80% thresholds (88.26% lines, 86.81% statements, 83.43% branches, 100% functions). Production build generates 43 PWA precache entries. Backend fixtures required approved local socket access after sandbox EPERM failures; the authorized rerun passed. The build retains a nonfatal warning about future native-config support for __dirname.

No new image rollout or browser acceptance has been performed for this toolchain. Next: verify the generated application in Chrome, rebuild/roll out patched images with preserved resource identities, and continue the remaining platform roadmap. The goal remains active.

References: [Vite migration](https://vite.dev/guide/migration), [Vitest migration](https://vitest.dev/guide/migration/).

[Evidence](output/verification/toolchain-security-20261201.md)

## Compatible dependency security fixes — 2026-12-01

Updated compatible dependency resolutions, including shell-quote 1.12.0, cross-spawn 7.1.2, Engine.IO 6.6.13 and Handlebars 4.7.10. A narrowly scoped TypeScript ESLint parser override resolves minimatch 9.0.9. The shell-quote regression demonstrates the previous comment/newline serialization defect without executing unsafe shell input and passes with the update.

Verification: backend 86 suites / 681 tests, frontend 23 files / 164 tests, code-runner 30 tests, tooling security 4 tests, all workspace lint and all three builds pass. Tooling/TLS/Kubernetes combined checks passed 15 tests; npm dependency resolution and whitespace checks pass.

Final npm audit: full graph 25 advisories (2 critical, 1 high, 20 moderate, 2 low); production-only graph 6 moderate, zero high/critical. Remaining high/critical entries are tinypool, Vitest and Vite. Initial full graph was 32 (4 critical, 11 high, 15 moderate, 2 low); advisory metadata changed during the work, so this is a snapshot comparison, not a fixed-dataset reduction measurement. Both audits intentionally exit nonzero while advisories remain.

These are local dependency graph results, not deployed-image scans. Existing running images have not been rebuilt or rolled out with these dependency updates. The Vite/Vitest upgrade, remaining moderate advisories and patched-image rollout remain open; the master-platform goal remains active.

[Dependency security evidence](output/verification/dependency-security-20261201.md)

## Browser RAG journey and mobile overflow fix — 2026-12-01

Real Chrome now passes the deployed HTTPS RAG journey: login with disposable credentials, empty-file rejection without persistence, TXT upload, automatic queued-to-ready refresh, question submission, visible Phi3 answer and source citation, authenticated reload after backend restart, and confirmed UI deletion. The same run checks second-owner isolation, exact published-source preservation, and retrieval after restart. All exact fixture accounts, source records, vectors, empty owned collection and registration were removed; PVC/Secret identities were unchanged.

The stricter browser check reproduced a real 375px overflow inside the application's content scroller that the earlier document-width check missed. Knowledge now uses a bounded single-column grid below the desktop breakpoint, allows its panels to shrink, wraps long content, and preserves single-line status/pagination controls. The verifier waits for sidebar transitions and checks both document and internal scroll widths at 1440/768/375. Reviewed mobile screenshots show the answer/citation and controls within the viewport. Build and lint pass.

Deployed `kfive-ai-frontend:rag-responsive-20261201-v2`; imported index `sha256:ec82df0b6e3b10389277a7b1c0a3c8b3c13c2b01f324223a2711c359af711fdd` was verified to contain the built amd64 manifest `sha256:1a5f0489d151020363c8da3687342c16162de7d8e83b9dce1c8d954e861318e0`. Rollout was guarded by the previous image, with rollback on failed readiness/identity checks. The interrupted November 30 build had no live process or image and was rebuilt, not assumed complete.

Functional acceptance passes; visual-baseline comparison remains INCONCLUSIVE and accessibility/Core Web Vitals were not audited. The build-time npm graph reported 28 advisories (3 critical, 11 high, 12 moderate, 2 low); this is not a runtime image scan or a clean security claim. Unattended host-bridge reboot recovery, in-flight crash acceptance on this deployment, other workers, distributed coordination and the remaining master-platform requirements are still open.

[Browser evidence](output/verification/kind-rag-browser-live.json) · [Reproduced overflow](output/verification/kind-rag-browser-overflow.json) · [Rollout](output/verification/kind-rag-responsive-rollout.json) · [Mobile answer](output/verification/kind-rag-answer-375.png).

## Deployed durable RAG indexing and retrieval — 2026-11-30

Enabled the existing production RAG worker in local kind with the installed `all-minilm:22m` embedding model. Preflight found zero stored/queued sources and the correct atomic quota index. The resource-version-guarded configuration rollout preserved PVC and Secret identities; vector cleanup remains disabled. Added an opt-in `k8s/local-rag` overlay and `kind:up -- --with-rag` path, which includes trusted local TLS. Setup verifies the model is installed and refuses accidental worker disablement. Five TLS/RAG profile tests pass; shell syntax and whitespace checks pass.

Real HTTPS acceptance now passes queued-to-ready indexing, real local embeddings, a Phi3 answer with the owned source reference, second-user list/delete/query isolation, exact published-source preservation through backend restart, and retrieval after restart. Both fixture users, the source, its vectors, empty owned collection and registration were removed; PVC/Secret identities were unchanged. This verifies the deployed API/worker path, not browser upload controls or crash-during-indexing recovery on this deployment.

The first attempt found the host Ollama bridge stopped after its temporary directory was recreated. Existing guarded recovery verified the empty directory, exact node bind inode and all consumers, restored ownership in place, and started the bridge without recreating the cluster. The test cleanup's module path was corrected; both initial empty fixture accounts were removed and absence verified before the passing rerun. Unattended host-reboot recovery of the bridge remains open. Model selection and RAG configuration now persist in the opt-in profile, but the full setup/image-loading command was not rerun.

[Live RAG evidence](output/verification/kind-rag-live.json) · [Configuration rollout](output/verification/kind-rag-rollout.json). Cleanup enrollment, historical orphan reconciliation, distributed project coordination, document/repository adapters, Benchmark workers, Notebook isolation and other master-platform requirements remain open.

## Trusted local HTTPS and browser acceptance — 2026-11-30

The earlier HTTP login blocker is resolved on `https://kfive.local:8088`. Live TLS verification succeeds with the local certificate, public origin and CORS agree, and all seven core pods are Ready. Real Chrome, without certificate-error bypass or insecure-origin overrides, passes login, Knowledge 50+1 cursor pagination and back navigation, Knowledge/Benchmark viewport bounds at 1440/768/375, authenticated reload, and zero page runtime errors. The exact fixture account and 51 metadata-only sources were deleted and absence verified.

Added a declarative `k8s/local-tls` overlay and `kind:up -- --with-local-tls` support for subsequent core deployments with an existing validated TLS Secret. Normal setup now refuses an HTTP downgrade before mutations, pins kubectl to kind-kfive, and refuses unsupported TLS/observability/GitOps combinations. Four TLS tests and six existing Kubernetes contracts pass. Read-only live comparison proves the overlay's routes, origin and certificate mount match the current deployment; the complete setup command was not rerun against application images.

The certificate is locally trusted, not public-domain/remote TLS acceptance. Automatic renewal, certificate rotation and additional ingress routes remain open. RAG ingestion is unavailable in this deployment; these browser checks prove metadata history navigation, not indexing. Benchmark worker execution, Notebook isolation, remote-provider/cluster gates, visual-baseline comparison and accessibility acceptance remain incomplete. The full goal stays active.

[Browser evidence](output/verification/kind-frontend-live.json) · [Overlay comparison](output/verification/kind-tls-overlay-live.json).

## Frontend rollout and secure-origin browser gate — 2026-11-30

Built and deployed `kfive-ai-frontend:acceptance-20261130`. The imported index `sha256:5130490ee76fd205ed832e0c73c6651e56cbcd8ca3000be6242f81a16f8a509c` contains exactly the built amd64 manifest `sha256:50d880a7b4b8b39b37fa1e0ce8e7c18bedd91d43394a35fed031464a47f73002`; frontend rollout is Ready. Build/lint and all 23 frontend files / 164 tests pass. Production dependency audit has zero high/critical and four moderate findings (the full build-time dependency graph has additional advisories).

New real-Chrome acceptance uses the actual ingress, real login, and an exact disposable account with 51 metadata-only sources to exercise cursor navigation at 1440/768/375. It fails before navigation: `http://kfive.local:8088` is an insecure context, with `crypto.randomUUID` and Web Locks unavailable. Login displays “Secure browser session identity is unavailable.” Redacted screenshot inspection confirms the error. Both runs removed the exact account and 51 records and verified absence; no vectors were created. No auth guard or browser security setting was weakened.

Verdict for authenticated browser use on this origin: DO NOT SHIP. Pagination/responsive interaction checks have not run past login, visual baseline is inconclusive, and accessibility was not audited. Next: provide a trusted HTTPS path for the local kind application with matching public origin/CORS, then rerun `scripts/verify-kind-frontend-live.cjs`. Frontend deployment is not browser acceptance. RAG/Benchmark worker, Notebook isolation, remote-provider/cluster and other master-platform gates remain open.

[Browser evidence](output/verification/kind-frontend-live.json) · [Redacted screenshot](output/verification/kind-frontend-failure.png).

## Current-source backend rollout — verified November 25, checkpointed November 30

The November 25 backend/importer build was deployed after draining the old API writer and applying both additive quota indexes. RAG source and Benchmark run counts were zero before and after migration. Both workloads reached Ready on the verified imported image index `sha256:cb3ae3d755178e4d63e80fff56d2389734eb51b0ffdd5e857109100df9585776`, containing the built amd64 manifest `sha256:0cdfe1080aeedb478c55e3f1b202752a8fbea2df093ae1f272c4b902cf82469e`. PVC and Secret identities were preserved. The initial manifest-versus-index assertion triggered rollback; the corrected check verifies the exact index-to-manifest mapping before rollout.

Live current-image importer acceptance passed concurrency, hostile rejection, owner/network isolation, outage/recovery, and backend restart persistence with exact fixture cleanup. Core acceptance also completed with exit code 0: authenticated real Phi3 streaming, bridge restart, MongoDB/backend restart, and exact saved-conversation preservation. Core fixture `6b06d58e4307ba24c7f10132` was deleted with absence checked. Backend production audit reported zero high/critical and two moderate findings. These are November 25 results; November 30 resumption separately confirms all seven core pods Ready.

Frontend remains on the previous image and is being rebuilt. Opt-in background RAG/cleanup, Benchmark worker deployment, browser acceptance of the updated application, Notebook host isolation, and remote infrastructure/provider gates remain open. The full platform goal is not complete.

[Rollout evidence](output/verification/kind-current-source-rollout-20261125.json) · [Importer evidence](output/verification/kind-current-source-importer-20261125.json).

## Recovered kind application acceptance — 2026-11-25

The recovered local kind deployment passes the existing production importer verifier: two concurrent near-limit uploads, three hostile archive rejections, owner isolation, nine datastore network denials with four positive controls, importer outage/recovery, and stored-report persistence after backend restart. Seven exact fixture accounts/reports were removed; PVC/Secret and Compose-volume identities were unchanged.

The strengthened core verifier now selects `kind-kfive` explicitly, bounds kubectl calls, compares the entire saved conversation after MongoDB/backend restart, and guards cleanup by both user ID and generated email. Live frontend/readiness/Socket.IO handshake, authenticated model discovery, real Phi3 streaming, bridge restart, login persistence, and exact conversation preservation all pass. The exact test account and conversation were removed and absence verified.

These checks used backend/importer image `sha256:62f394205b20d97580ad77971506e705e84b5e20316fcc485a0283c2c0412dce`, imported November 20. They establish recovery of that deployment, not acceptance of newer RAG/Benchmark/importer source changes, a host reboot, a full browser workflow, or remote/multi-node behavior. Current-source image deployment with required quota-index rollout remains the next local deployment gate. Notebook AppArmor and external infrastructure/provider requirements remain open.

[Core evidence](output/verification/kind-core-recovery-20261125.md) · [Importer evidence](output/verification/kind-importer-recovery-20261125.json).

## Kind socket recovery and current-boot verification — 2026-11-25

The guarded recovery tool restored the missing ownership marker in the existing empty root-owned Ollama socket directory after checking the exact kind node, read-only bind mount, stopped bridge, and absence of unexpected consumers. The directory inode stayed `58:153`; the cluster was not recreated. Starting the existing bridge restored its health endpoint and backend Unix-socket access to all five installed host Ollama models.

Current runtime evidence supersedes the earlier unavailable-deployment observation: all seven core pods are Ready and ingress `/api/v1/health` returns healthy. The importer boot unit is enabled and active; its installed script matches the repository SHA-256. Current-boot journal evidence shows socket provisioning completed at 07:46:35 UTC, before kubelet became active at 07:46:36, following node startup at 07:46:29. The tmpfs retains noexec/nosuid/nodev, 1 MiB, directory 10001:10002:770, and socket 10001:10002:660. All five PVC UIDs match the earlier recorded identities.

All 14 socket recovery/lifecycle/manifest tests pass outside the sandbox. This turn repaired the bridge and inspected the already completed node boot; it did not initiate another node restart or verify application-data contents. It does not establish current-source deployment, authenticated inference/import acceptance, host-reboot persistence of the Ollama bridge, Notebook AppArmor recovery, or remote/multi-node acceptance. Those and the remaining platform requirements stay open.

[Live evidence](output/verification/kind-socket-recovery-20261125.md).

## Importer socket boot provisioning — 2026-11-25

The kind setup now installs a guarded, root-owned systemd oneshot that provisions and validates the importer tmpfs before kubelet on each boot. The original 1 MiB noexec/nosuid/nodev mount, ownership, socket-only contents, and symlink checks remain. Installation is repeatable, refuses foreign or modified files and writable parent directories, and changes no application volumes. Seven focused lifecycle/manifest tests pass; shell syntax and systemd unit verification pass. Lifecycle tests simulate privileged operations and are not live restart acceptance.

Live preflight found Docker exec now succeeds in the kind node, but the existing ownership marker `/tmp/kfive-kind-ollama/.kfive-owned` is absent on both host and node bind mount. The ownership guard therefore prevents installation; no cluster restart, security relaxation, marker recreation, or application-data mutation was attempted. Five existing PVC identities were recorded. Live installation/restart acceptance and deliberate recovery of the missing bridge ownership state remain open. Compose AppArmor health-probe failure is not claimed resolved. [Evidence](output/verification/importer-socket-boot-20261125.md).

## Combined backend gate and deployment readiness — 2026-11-25

The current working tree passes the complete backend suite: **86 suites / 681 tests**. The retained RAG, importer, and Benchmark changes therefore pass together at source level. [Evidence](output/verification/backend-and-deployment-readiness-20261125.md).

Read-only deployment inspection found the Compose services stopped except for an unhealthy importer whose exec health probe fails at the host AppArmor profile transition. The local kind datastores, frontend, and Traefik are Ready, but backend/importer are 0/1 because their guarded `/run/kfive-repository-importer` tmpfs is missing after node restart. The setup script provisions it only once. Guarded boot-time provisioning and restart acceptance are now a concrete infrastructure prerequisite; AppArmor-host repair remains a separate requirement. No deployment, datastore, or security configuration was changed during this inspection. The full platform goal remains active.

## Atomic Benchmark retention quota — 2026-11-25

Benchmark admission now stores a private immutable integer retention slot on the run document. A unique partial owner/slot index bounds updated writers to 100 retained runs across all statuses and project/workspace scopes. Run insertion and reservation are one operation; run deletion releases the slot. Legacy and malformed-slot records reserve capacity without being rewritten. Existing owners above the limit retain their data and cannot add more. A missing/incompatible enforcing index fails closed. Only slot collisions retry; active-owner conflicts retain the existing 429 response, while quota rejection is 409.

Backend build/lint and all seven Benchmark suites / 47 tests pass. Eight independent production-repository writers competing for four remaining slots admitted exactly four runs and rejected 28, preserving 96 existing records. A separate owner admitted exactly 100 under contention. Crash-after-insert, deletion/readmission, pre-existing over-limit preservation, private projections, additive migration idempotence, and missing-index rejection pass. The authenticated production API admits run 100, rejects run 101, and preserves the one-active-run limit without consuming a slot. MongoDB/API restart preserves exact retained records and the enforcing index. [Evidence](output/verification/benchmark-retention-live.json).

Rollout requires draining every old slotless writer and verifying the additive index before reopening benchmark admission. Existing application data has not been migrated by these isolated checks. Production-scale index-build duration, distributed project coordination, cross-host failure matrices, container GPU, and external-provider acceptance remain open. Reproduce the bounded acceptance with `npm run verify:benchmark-retention` after building the backend.

## Benchmark recovery across worker processes — 2026-11-23

Separate production BullMQ worker processes now pass two local failure scenarios through the real API reconciler, Redis, MongoDB, and Ollama HTTP adapter against a loopback provider fixture. Lease, queue-lock, reconciliation, and run-timeout settings were unchanged.

A test-only launcher pauses the first worker immediately after an actual checkpoint commit; SIGKILL then terminates it. A separate unmodified worker resumes through queue/reconciler recovery, preserving the first result and completing exactly six total HTTP calls with one start event. Recovery took 119,035 ms. In the second scenario, SIGSTOP suspends a worker during an open HTTP call. Another process acquires a newer fence and interrupts that uncertain run without replay. After SIGCONT, the stale process closes its stream and cannot change the replacement's terminal record. Recovery and stale-worker cleanup took 117,489 ms.

The two exact fixture runs were deleted through the authenticated owner API; worker processes and temporary containers/network were removed, and pre-existing volume identities were unchanged. Script syntax and whitespace checks pass. [Live evidence](output/verification/benchmark-worker-recovery-live.json). Reproduce with `npm run verify:benchmark-worker-recovery` after building the backend. The checkpoint pause exists only in the test launcher; no production pause flag was added.

This establishes same-host worker-process crash/suspension recovery with real queue/datastore behavior. It does not establish cross-host partitions, clock/failover behavior, Redis counter rollback/restore, remote-provider billing/cancellation, container GPU access, or distributed retention/project coordination. Those requirements and the broader master-platform roadmap remain open.

## Benchmark lease expiry and checkpoint takeover — 2026-11-23

Reproduced and fixed two lease failures: a renewal that never replies previously left its worker active indefinitely, and a delayed acquisition acknowledgement granted a fresh local lease after its original TTL. A monotonic deadline now starts before the Redis request, expires independently of pending renewal I/O, rejects late acquisition replies, and cannot be revived by late renewal replies. The signal getter checks elapsed time synchronously after event-loop delay. Execution rechecks ownership before dispatch/checkpoint/terminal mutations; Mongo takeover requires a strictly newer fence, including cancellation and uncertain-call recovery.

Backend build/lint and all seven Benchmark suites / 45 tests pass. Isolated real Redis/MongoDB acceptance uses the default 30-second lease and a held renewal reply. Replacement resumes an actual committed checkpoint with exactly six total synthetic calls, retains the first result, and does not duplicate the start event. Mongo rejects an older executor even when its local signal is unaware of expiry. The real Ollama HTTP adapter closes a held loopback fixture stream on lease loss; replacement interrupts the uncertain call without replay or stale overwrite. Exact records, temporary containers/network were removed; existing volume identities were preserved. [Evidence](output/verification/benchmark-lease-live.json). Reproduce with `npm run verify:benchmark-lease` after building the backend.

This verifies production lease/executor code against real datastores with controlled pauses and synthetic/local HTTP provider responses. It is not a complete cross-host worker-process failure matrix, GPU proof, or external-provider billing/cancellation acceptance. Already-issued remote work cannot be undone by local cancellation. Redis fence rollback/restore, cross-host timing/failover, multi-replica retention quotas, and distributed project coordination remain open; the full master-platform goal stays active.

## Repository importer report consistency — 2026-11-22

The shared importer response validator now reconciles the complete tree with file/directory/byte/depth/test totals and language aggregates, rejects duplicate/colliding paths, requires manifests to match package files, and verifies dependency/framework references and capped signal evidence. Retained dependency counts account for the documented global cap and sensitive-spec omission. Checks use bounded metadata; the API does not reopen or decompress the archive.

This work also fixed valid explicit ZIP directories being rejected by the response validator: canonical trailing-slash directory entries now pass, with file-only fields rejected on directories. Real isolated-child and Unix-socket parser tests cover directory reports. Contradictory responses are rejected and a subsequent valid request succeeds.

Backend build/lint and 69 focused tests pass. The compiled production child-process verifier passes concurrent parsing, parent responsiveness, encrypted-input errors, forged-summary rejection, subsequent recovery, and zero remaining children. [Evidence](output/verification/repository-report-contract.json). This is local source/native-process acceptance; existing deployment images have not been replaced. Internal consistency is not independent verification of archive contents. Broader fuzz/soak/sizing, portable multi-node isolation, and distributed quotas/leases remain unfinished.

## Legacy RAG indexing reconciliation — 2026-11-22

Added a forward-only maintenance migration for old synchronous sources left indexing without a lease. Read-only inspection emits an owner-scoped manifest of at most 100 IDs/hashes/timestamps. Application requires an explicit stopped-writer attestation and matches each record's identity, owner, hash, timestamp, and unleased/unpublished state before marking it failed. Whole-manifest validation precedes writes. Active, published, changed, and other-owner records are preserved; source content/metadata is retained, and the migration never deletes sources or vectors.

Isolated real-Mongo acceptance passed paging, read-only inspection, malformed-manifest rejection, conditional state changes, idempotence, and content preservation, alongside quota contention/restart and retry/publication regressions. [Evidence](output/verification/rag-quota-live.json) · [Operator procedure](docs/RAG_VECTOR_CLEANUP.md#legacy-synchronous-indexing-reconciliation).

This provides a tested recovery tool, not automatic abandonment detection or completed maintenance of existing data. All legacy writers must remain stopped during application; the attestation cannot enforce that externally. Historical orphan-only collections without trustworthy registrations still require operator reconciliation. Distributed project coordination and the broader platform roadmap remain unfinished.

## Automatic RAG vector cleanup — 2026-11-22

Cleanup ownership follow-up: collection registration now also constrains each candidate vector to its registered owner, including orphan vectors with no remaining source. Eleven focused cleanup tests, backend build/lint, and the final real-Ollama/Chroma/Chrome recovery run pass; a foreign-owner orphan survives repeated cleanup scans and its exact test fixture is removed afterward.

Opt-in `RAG_VECTOR_CLEANUP_ENABLED=true` now runs bounded metadata-only scans and deletes obsolete generation vectors and late writes after source deletion. Published generations, active leased writes, and legacy unleased indexing sources are preserved. MongoDB registration binds deletion authority to the Chroma endpoint/tenant/database and collection identity; unknown or unregistered data is preserved. Source-backed enrollment is read-only by default and idempotent with `--apply`.

The final isolated production native-API/Ollama/Chroma/Chrome run passed enrollment, removal of 100 obsolete vectors, active-write preservation across scan intervals, late-write cleanup, namespace mismatch protection, crash/retry/quota/browser acceptance, and datastore restart. Exact fixtures were removed and pre-existing volume identities preserved. Backend build/lint and 86 suites / 646 tests pass; production Compose and Kubernetes manifest contracts pass. [Live evidence](output/verification/rag-recovery-live.json) · [Rollout and recovery](docs/RAG_VECTOR_CLEANUP.md).

Templates default to disabled. Cleanup is eventual, with no fixed latency or sustained-load guarantee. Historical orphan-only collections without registration and legacy unleased indexing records still need reconciliation. Remote/Kubernetes worker execution, distributed project coordination, DOCX/repository ingestion, reranking, and the remaining platform phases are unfinished.

## Durable indexing retry and publication safety — 2026-11-22

The background worker retries adapter-classified transient failures at most three total attempts, with Mongo-server-time 5-second and 10-second backoff. Queued status prevents late heartbeats from erasing backoff; stale tokens cannot requeue another worker's attempt. Terminal validation, authorization, cancellation, and unknown errors do not receive automatic retries. The private input snapshot is retained on failure and removed when ready publication succeeds.

Real end-to-end acceptance exposed a Chroma adapter classification gap: HTTP 503 was previously terminal. The adapter now marks 408, 429, 500, 502, 503, and 504 retryable; 400/401/403/404/409/422/501/505 remain terminal. The isolated production API with real host Ollama/Chroma passes a proxy-injected 503, API restart during persisted backoff, and successful second-attempt publication. Three injected 503 responses pass real 5s/10s backoff and terminal exhaustion without a fourth dispatch. Existing crash/generation, browser upload/quota, ownership, datastore restart, exact cleanup, and volume-preservation checks also pass. [Evidence](output/verification/rag-recovery-live.json).

Publication error cleanup is now fenced: the repository returns whether its failure/requeue transition matched an active owner, and vector deletion occurs only after that confirmed transition. This prevents a lost Mongo ready acknowledgement from deleting already-published vectors. Unit regression covers uncertain publication and unavailable failure acknowledgement. An isolated real-Mongo test commits ready, simulates the lost reply, and verifies that ready metadata, generation, and synthetic vectors remain intact. [Evidence](output/verification/rag-quota-live.json).

Backend build/lint and all 85 suites / 632 tests pass. The 200-source quota is also verified at the real production API/browser boundary. This is local native acceptance, not remote/Kubernetes or distributed project coordination. Automatic stale-vector cleanup, late writes after deletion, and legacy synchronous-orphan reconciliation remain unfinished; full platform completion is still pending.


## Atomic Knowledge source quota — 2026-11-21

Admission now stores a private integer slot on the same source document. A unique partial `{ ownerId, quotaSlot }` index bounds new sources to 200 per owner across all statuses and scopes. Concurrent slot conflicts retry only another free slot; document deduplication and ambiguous database failures do not silently consume extra capacity. Deletion releases capacity atomically with source removal. Missing or incompatible enforcing indexes fail closed.

Legacy sources are preserved and reserve capacity without rewriting their data. Owners already over 200 keep their records and cannot add another. Before rollout, drain every old API writer: legacy writes without slots must not continue concurrently with the new admission algorithm. The additive migration does not delete or rewrite source data. With the target `MONGODB_URL` supplied through the approved environment, inspect using `node scripts/migrations/20261121-rag-quota-index.cjs`; add `--apply` to create the enforcing index, then inspect again before starting updated writers. This migration has been verified only in the isolated acceptance database, not applied to existing application data here.

[Live quota evidence](output/verification/rag-quota-live.json) proves eight-process contention, 196 preserved legacy records plus exactly four admitted sources, rejection beyond 200, an independent owner's separate allowance, deletion/readmission, a writer killed after insertion, duplicate-document behavior, fail-closed missing index, and Mongo restart persistence. Fixture accounts/container/network were removed and existing volume identities preserved. Current backend build/lint and 80 focused RAG/Knowledge tests pass.

The quota bounds source metadata/input count, not Chroma storage left by abandoned attempts. Automatic stale-vector garbage collection and late writes after deletion remain unfinished. Background recovery remains opt-in; remote/Kubernetes and distributed project coordination remain unverified.


### RAG real recovery acceptance — 2026-11-21

The opt-in background worker now passes production native-API acceptance with real host Ollama (`all-minilm:22m` embeddings and `phi3:latest` generation), isolated MongoDB/Redis/Chroma, and real Chrome. A response-delay proxy allows a real Chroma upsert to finish, then SIGKILL interrupts the API before publication. Restart waits for the natural 30-second lease expiry, claims attempt 2, and publishes only its generation. Private retry content is removed on publication. Chrome upload displays queued/indexing with deletion disabled, auto-refreshes to ready, and retains ready state after reload. All three datastores and the API restart with the source and vectors intact. Cross-owner read/delete rejection and owner deletion of both current/abandoned vectors pass.

Retrieval now constrains Chroma ranking to the published generation of each ready source, preventing stale vectors from consuming its result window. Live acceptance seeds 100 obsolete vectors and still retrieves the valid source for a real Phi3 answer. A separately reproduced startup bug is fixed: valid AI timeouts longer than 120 seconds no longer violate the Chroma client's maximum; its timeout is capped independently.

Evidence: [live report](output/verification/rag-recovery-live.json) and [browser screenshot](output/verification/rag-recovery-browser.png). Exact test accounts, vectors, temporary containers, and network were removed; existing volume identities were preserved. Non-root Chroma uses stdout logging in the verifier. Backend build/lint, all 84 backend suites / 601 tests, and 16 frontend Knowledge tests pass.

This is a native local topology, not remote/Kubernetes or distributed project acceptance. Background indexing stays opt-in. Automatic stale-vector garbage collection (including late writes during deletion), atomic source quotas, legacy synchronous-orphan reconciliation, provider retry policy, and broader worker scheduling remain pending. Full master-platform completion remains active.


### RAG worker checkpoint — 2026-11-21

Opt-in `RAG_BACKGROUND_INDEXING_ENABLED=true` now persists queued ingestion and runs a bounded Mongo-backed polling worker inside the API process. Server-time claims, heartbeat renewal, generation-specific vector IDs, fenced publication, bounded exhausted-attempt terminalization, and shutdown draining are integrated. Default remains synchronous. Existing unclaimed synchronous records are not taken over.

Backend build/lint and 91 focused tests pass; frontend build passes. Isolated real-Mongo acceptance with synthetic embedding/vector adapters passes two-worker claim contention, abandoned-claim discovery, expired-worker publication rejection, replacement-vector preservation, snapshot removal, and attempt exhaustion. The live test caught and fixed a private-field candidate projection bug. [Evidence](output/verification/rag-worker-live.json).

This does not complete durable RAG acceptance. Real Ollama/Chroma crash/restart/browser acceptance, stale-generation vector garbage collection/retrieval saturation, atomic source quotas, and distributed project coordination remain. Provider errors currently terminalize rather than retry; expired abandoned claims retry at most three times. Source fixtures were deleted exactly. Docker initially reported a zombie-process removal failure; after the container exited, retry removed its exact container record successfully. No existing application volumes were modified.


## 2026-11-21 Benchmark native-host/browser and limit acceptance — Implemented slices

Real host Ollama/Phi3 runs now pass six-call execution, SSE reconnect, compatible-run browser comparison/export, second-user isolation, queued cancellation, complete MongoDB/Redis/API/worker restart, and SIGKILL/lease-expiry interruption without retrying an uncertain provider call. Sanitized NVIDIA snapshots plus matching Ollama VRAM allocation and NVIDIA process observations establish host GPU offload. The browser regression also found and fixed a comparison dropdown that exceeded its card at 375 pixels.

A separate live local provider fixture passes exact 16-KiB UTF-8 output and overflow rejection, the unmodified 180-second timeout, provider-connection closure on cancellation, healthy two-worker serialization, 100-record retention/pagination/deletion/readmission, and concurrent active-owner admission. Disposable fixture cleanup preserves existing Docker volume identities. Backend/frontend builds and lint, 40 backend Benchmark tests, six frontend Benchmark model tests, tooling and syntax checks pass. See [evidence](output/verification/benchmark-host-live.md).

Benchmarks remain **Experimental**: Compose bridge/container GPU, external-provider billing/cancellation, safe checkpoint takeover, lease-loss/stale-worker fencing, atomic multi-replica quota enforcement, and remote/Kubernetes acceptance are still pending. No external provider endpoint/key is configured in the checked repository environment; the required provider details have been requested. The next independent implementation work is durable RAG indexing/recovery and pagination. Notebook's AppArmor-host failure remains unresolved; the master platform goal is not complete.

## 2026-11-20 Notebook dependency/image locking — Implemented source/build slice

The selected CPython 3.12/Linux amd64 runtime now has a complete 52-package wheel-hash lock with all existing versions preserved. Both images build under mandatory hash checking and pass all 68 image tests. Enabled API/broker configuration rejects mutable image references; each execution creates its runtime and independent verifier by exact inspected content IDs. Local startup resolves build tags before exporting immutable IDs to Compose. Docker AppArmor capability metadata is recognized without relaxing the required profile or canary.

Full backend regression passes 83 suites / 583 tests, along with backend build/lint, locking/tooling/Compose contracts, deterministic lock regeneration, and offline hash-tamper rejection. The real required AppArmor canary still fails at Docker runtime input preload: daemon logs show an AppArmor exec profile-transition `operation not permitted`. Exact canary container cleanup passes. Host profiles and privileges were not changed. Notebook remains **Experimental**; functioning AppArmor-host E2E, worker/browser acceptance of these images, horizontal fencing, and remote/Kubernetes proof remain pending. See [evidence](output/verification/notebook-locking.md).

## 2026-11-20 Repository Analyzer local-kind importer — Implemented slice / Experimental feature

- A separate non-root importer pod now serves the existing fixed Unix-socket protocol on the local kind node. The backend receives a read-only socket-directory mount and supplemental group access; importer mode is explicit with no process fallback.
- Guarded node-local tmpfs provisioning, default-deny policy with DNS exclusion, no secrets/API token/application-data mounts, read-only root, dropped capabilities, runtime-default seccomp, 512 MiB/one CPU/zero swap/zero core limits, and a verified 256-PID pod cgroup bound provide the selected local boundary.
- Real Traefik/API/Mongo acceptance passed two concurrent 9,699,328-byte/2,000-entry/20-manifest imports, peak two importer parser children, cross-owner `404`, three hostile rejections without persistence, nine datastore denials plus DNS TCP denial with positive controls, fixed unavailable behavior with existing-report reads, recovery, backend-restart persistence, seven exact-user/report cleanup, and unchanged Kubernetes Secret/PVC plus Compose volume identities.
- Runtime review fixed inherited unlimited core dumps. Verifier review fixed virtual-Host routing and replaced waiting for deletion of retained terminated Pod API records with checking actual container termination; no finalizers or data volumes were removed. The host still retains some completed Pod records, so full pod garbage collection is not claimed.

This is **Implemented local-kind acceptance**, not portable/multi-node Kubernetes, tenant isolation, registry-image immutability, exhaustive hostile-resource safety, or production certification. Repository Analyzer and Kubernetes remain **Experimental**. See [evidence](output/verification/repository-importer-kubernetes-live.md) and [the completion plan](docs/COMPLETION_PLAN.md).

## 2026-11-20 Repository Analyzer target-host resource acceptance — Implemented slice / Experimental feature

- Replaced cumulative Unix-socket `Buffer.concat` assembly with one exact preallocated frame after bounded header validation. The importer now admits at most four total connections, expires partial input after two seconds, rejects delayed trailing data, and retains the two-active-parser limit.
- Replaced the archive path collision all-prior-key scan with a path-depth-bounded index while retaining case, Unicode normalization, file/directory, ancestor-file, and descendant collision rejection. Local and production Compose now set importer `memswap_limit` equal to the 512 MiB memory limit, producing `memory.swap.max=0` alongside 1 CPU and 48 PIDs.
- Review-driven TDD reproduced all four gaps. Live-verifier regressions also covered dotted cgroup-v2 counters, sequential registration under the in-flight auth limiter, full-set cleanup preflight, and passing only three existing Mongo variables—not the repository `.env`—to the hardened cleanup client.
- The real frontend-proxy/API/MongoDB/Unix-socket path passed two concurrent deterministic 9,699,328-byte archives with 2,000 entries and 20 manifests each, a fixed third `429 REPOSITORY_ANALYZER_BUSY`, exact 2,001-entry/greater-than-100:1-compression-ratio/21-manifest rejection, report reads, recovery canary, and readiness. Across 213 five-millisecond samples, importer memory reached 198,205,440 bytes, importer children reached two, PIDs reached 26, backend parser children and swap stayed zero, CPU recorded 526,459 microseconds and three throttled periods, and OOM/PID-limit events and container restart/OOM-kill state were unchanged.
- Exact cleanup removed all seven final-run users and reports. A separate guarded recovery removed 12 temporary users left by two deliberately failed verifier iterations only after exact two-family label preflight. All six protected persistent-volume identities and the socket-volume identity were unchanged; no volume was removed or recreated.
- The interrupted checkpoint's remaining build/lint, importer/production contract, local/production Compose render, and diff checks passed on resumption. The production dependency audit reports zero critical/high and six remaining moderate dependency findings. Full backend/frontend regression counts are carried forward from the completed pre-interruption run; the evidence distinguishes those results and historical reviews from the resumed checks.

This is **Implemented bounded target-host acceptance for the selected Compose workloads**, not exhaustive native-allocation safety, ZIP fuzzing, soak/performance sizing, production certification, distributed quota proof, or Kubernetes importer isolation. Repository Analyzer remains **Experimental**. See [live evidence](output/verification/repository-importer-resources-live.md) and [security boundaries](docs/REPOSITORY_ANALYZER.md).

## 2026-11-13 Repository Analyzer dedicated Compose importer — Implemented slice / Experimental feature

Local and production Compose now run repository ZIP parsing in a dedicated `10001:10002` importer container over a fixed `0660` Unix socket. The backend receives only a read-only socket-volume mount plus group `10002`; the importer has `network_mode: none`, no application/data/secret/Docker-socket mounts, a read-only root, a 32 MiB no-exec tmpfs, all capabilities dropped, no-new-privileges, zero core dumps, a 48-PID/512 MiB/1-CPU ceiling, and a bounded one-shot parser child. Socket mode is explicit and has no process fallback. Importer absence reports an unavailable dependency, disables new analysis, returns fixed `503 REPOSITORY_ANALYZER_UNAVAILABLE`, and cannot persist a failed report; existing report read/list/delete paths remain available.

The real local frontend-proxy/API path passed valid persistence, encrypted rejection without persistence, importer SIGKILL, exact stale-socket recovery, unavailable status and fixed 503, offline reads of an existing report, parser-child observation only below the importer, backend/importer restart persistence, protected and ephemeral socket-volume identity preservation, fixed-field log non-disclosure, and exact two-user/report cleanup. The production dependency high introduced by Mongoose 8.24.6 was reproduced and removed with the narrow 8.24.7 patch; six moderate findings requiring breaking upgrades remain tracked. Compose exec healthchecks are reported unhealthy on this AppArmor host, so live UDS/API probes are the authoritative availability proof. See [live evidence](output/verification/repository-importer-container-live.md) and [security boundaries](docs/REPOSITORY_ANALYZER.md).

This slice is **Implemented for local and production Compose topology**, not Kubernetes or a complete production security certification. The 2026-11-20 slice above subsequently passed a selected adversarial target-host workload; broader fuzz/soak/sizing, stronger cross-field report consistency, Kubernetes importer isolation, distributed leases/quotas, and the planned adapters/intelligence features remain. Repository Analyzer remains **Experimental**.

## 2026-11-06 Repository Analyzer child-process isolation — Implemented slice / Experimental feature

- Moved the production ZIP analyzer behind a one-shot Node child process while preserving the injected analyzer seam used by unit tests. Launch uses the fixed Node executable and worker path, `shell: false`, a fixed working directory, only `NODE_ENV=production`, 96 MiB V8 old space plus 8 MiB semi-space, a hard parent deadline, and a 4 MiB response ceiling.
- Added one exact binary request frame (version, bounded JSON metadata, raw archive bytes), a versioned success/error response, allowlisted error reconstruction, exact response-key/shape bounds, and source filename/MIME/byte/SHA-256 provenance checks before persistence. Crashes, spawn/stdin failures, malformed or oversized output, protocol errors, worker failures, and timeout paths return fixed safe errors; stderr is discarded.
- Review-driven TDD closed an observer lifecycle leak: listeners and the deadline are now armed before the verifier callback, and a throwing callback kills the child and resolves only after close. Focused coverage passed 3 suites / 57 tests; full backend passed 82 / 565.
- Compiled verification ran two valid analyses concurrently in distinct children, preserved the canonical encrypted-entry error in a third, advanced the parent heartbeat, matched direct analyzer results, and left zero children. The final Compose image passed authenticated multipart upload, Mongo persistence/retrieval, encrypted rejection without persistence, deletion, exact nonce-user cleanup, readiness, and six protected-volume identity checks.
- The exact image also ran two children as UID 1000 in a disposable network-none, read-only, capability-dropped, no-new-privileges, 32-PID, 256-MiB, one-CPU container with no mounts.

This slice is **Implemented process/event-loop/crash isolation**, not by itself a security sandbox. At this checkpoint the child still shared the backend container's UID, filesystem, process/network namespaces, and cgroup; the 2026-11-13 slice subsequently moved it behind a dedicated non-root/network-disabled Compose importer, and the 2026-11-20 slice passed selected target-host resource shapes. V8 heap flags still do not bound all native memory. Repository Analyzer remains **Experimental** pending stronger cross-field response validation, broader fuzz/soak/sizing, and Kubernetes isolation. See [live evidence](output/verification/repository-importer-process-live.md) and [security boundaries](docs/REPOSITORY_ANALYZER.md).

## 2026-11-05 Repository Analyzer bounded ZIP end discovery — Experimental

- Replaced two independent ZIP end-of-central-directory scans with one shared inspector used for encryption detection and comment sanitization. It searches only the classic 65,557-byte tail window, considers at most eight structurally plausible candidates, and permits at most 2,001 cumulative central-header visits.
- The inspector requires checked single-disk count/offset/size arithmetic and exactly one fully validated classic EOCD. ZIP64 sentinels, multi-disk records, excessive candidates/work, and multiple coherent interpretations fail closed. Encryption remains rejected from both the selected central directory and the downstream entry path; ordinary comments, the maximum 65,535-byte comment, empty archives, and the existing 2,001-entry limit retain explicit regressions.
- RED reproduced the amplification: the 3.08 MiB / 65,534-header / 2,978-candidate shape spent about 24.0 seconds in the hostile test and exceeded its 10-second timeout. The deterministic regression now caps observable central-header reads, while the final built-code verifier rejected the full shape as `INVALID_REPOSITORY_ARCHIVE` in 0.356 ms with 0.381 ms zero-delay timer lag under a 250 ms host ceiling.

This closed the identified synchronous end-record amplification and split-interpretation defect. At that checkpoint ZIP parsing still shared the backend process; later slices added bounded child-process availability, a dedicated Compose importer, and selected target-host resource acceptance. Repository Analyzer remains **Experimental** because fuzz/soak/sizing coverage is not comprehensive, cross-field validation remains bounded rather than exhaustive, and Kubernetes isolation has not passed. See [live evidence](output/verification/repository-archive-end-record-live.md) and [security boundaries](docs/REPOSITORY_ANALYZER.md).

## 2026-11-05 Repository Analyzer retained-history pagination — Experimental

- Workspace, exact-project, and deleted-project recovery history now return strict 50-item pages with scope-specific totals and a maximum of ten pages. Stable `createdAt DESC, _id DESC` ordering and matching compound indexes make equal-timestamp records deterministic; list responses remain bounded summaries and preserve the existing `analyses` plus page-local `count` fields.
- Page input is canonical and bounded: omitted means page 1; zero, signs, leading zeroes, fractions, repeated parameters, values above ten, and pages beyond the current scope's last page return 400. The frontend rejects inconsistent pagination envelopes, invalidates stale detail requests during navigation, and retreats one page after deletion of the final visible item.
- Disposable nonce `dc11e01d5654` exercised 100 equal-timestamp reports through real API and browser paths. Both pages passed in workspace, project, and orphan scopes; a second owner saw zero; page 2 opened report 049 in Chrome with no console errors. Exact cleanup left zero matching reports/projects/users, and the six pre-existing KFive named volumes retained their identities.
- The merge security gate detected newly published high-severity advisories in `follow-redirects` 1.16.1 and Joi 17.13.8. Compatible lockfile upgrades to 1.16.2 and 17.13.9 cleared all production critical/high findings; six previously bounded moderate findings still require separately reviewed breaking upgrades.

This closed the retained-history visibility gap. Later bounded-end-discovery, child-process, dedicated Compose importer, and selected target-host resource slices removed the identified amplification and added availability/container isolation; broader fuzz/soak/sizing, Kubernetes isolation, and stronger semantic consistency remain critical work. Repository Analyzer remains **Experimental**. See [live evidence](output/verification/repository-pagination-live.md) and [design/security boundaries](docs/REPOSITORY_ANALYZER.md).

## 2026-10-27 presented refresh-session replacement — Experimental

- Cookie-mode login and registration now treat the browser's current refresh cookie as the exact predecessor session. After credentials and request validation succeed, the backend verifies that capability, removes its stored SHA-256 hash before appending the successor, and publishes the successor cookie only after both datastore operations succeed.
- Review-driven TDD started with two failing replacement contracts and now covers same-account and cross-account ordering, failed credentials/duplicate registration, correctly signed expired predecessors, datastore failure, bad signatures, malformed cookies, and unchanged legacy JSON behavior. The focused auth gate passes 4 suites / 21 tests.
- Disposable production-Compose nonce `8ee783fa1adb` proved same-account login and cross-account registration replacement against MongoDB: each predecessor count became zero, each successor count was one, an unrelated sentinel session remained one, predecessor replays returned 401 without clearing the successor cookie, and the successor refreshed successfully. Exact cleanup and protected-volume preservation passed.

This bounded presented-predecessor path is **Implemented**; overall authentication and Phase 15 remain **Experimental**. Cross-account revoke/append is not transactional on standalone MongoDB, and a stolen-token rotation that wins before the exact pull can leave another valid successor. All-session/token-family revocation, early access revocation, background sweeping, account-reset/MFA/key-rotation flows, broader browsers, multi-replica races, and remote acceptance remain incomplete. See [live evidence](output/verification/production-auth-session-replacement-live.md).

## 2026-10-27 cross-tab browser authentication coordination — Experimental

- Browser refresh, logout, and login/registration replacement now share one origin-wide Web Lock and a canonical version-4 persisted record. A monotonic epoch/phase prevents stale state writes, while a random per-login session identifier allows refresh followers to adopt only a successor from the same login session.
- Review-driven TDD found and fixed a cross-account replay defect: a delayed request from account A could otherwise adopt account B's access token after session replacement. A second review found that post-lock interceptor cleanup and post-await Zustand writes could erase or corrupt a newer login; compare-and-sign-out now runs under the auth lock, redirects are conditional, and coordinator subscriptions are the sole credential-state writer. Login/register also omit the prior bearer token.
- Coordinator and Axios regressions prove stale requests perform no refresh/retry as another account, stale failures/continuations preserve a newer session, invalid authentication responses fail closed, and lower-epoch Zustand writes cannot clobber newer state. The focused gate passes 3 files / 26 tests, including active version-3 to version-4 migration; the full frontend passes 23 files / 160 tests.
- One real logout 200 moved both tabs to the same signed-out epoch and `/login`, removed the refresh cookie, and both reloads made no authentication request. Console errors were zero. The disposable account was removed exactly, the browser closed, ordinary 15m/7d lifetimes were restored, and readiness returned green without removing a volume.

This bounded local two-tab Chromium/Web Locks path is **Implemented**; overall authentication and Phase 15 remain **Experimental**. The no-Web-Locks fallback is same-tab only. Same-origin XSS/service workers, more tabs/browsers, tab death between `Set-Cookie` and state persistence, multi-replica/remote behavior, live Socket.IO expiry, early access revocation, all-session/token-family revocation, background sweeping, reset/verification/MFA, and key rotation remain incomplete. A newer backend slice revokes the exact predecessor presented during successful browser replacement; failed/ambiguous logout still rolls browser state back even though server revocation may already have succeeded. See [cross-tab evidence](output/verification/production-auth-cross-tab-live.md) and [replacement evidence](output/verification/production-auth-session-replacement-live.md).

## 2026-10-26 expired refresh-session cleanup — Experimental

- A correctly signed expired refresh JWT is now removed lazily by an atomic hash-exact Mongo `$pull` when it is presented with the required cookie transport, exact Origin, and token-bound CSRF proof. The response remains generic and no-store. The matching browser cookie is cleared only when that mutation actually consumed the stored hash.
- TDD exposed and fixed the hash-absent stale-response case: an expired predecessor whose hash had already rotated away previously emitted a clearing cookie that could overwrite a successor. It now returns 401 without `Set-Cookie`; malformed/bad-signature tokens cause no session write. Focused route/policy/config/auth tests pass 5 suites / 42 tests.
- Disposable production-Compose nonce `590c580edbff` used the minimum valid 60-second refresh lifetime. It proved the exact signed lifetime, target-hash presence before and after natural expiry but before use, exact removal on the expired request, preservation of an unrelated sentinel session, idempotent replay without cookie clearing, no mutation for a bad signature, restart persistence, exact cleanup, and protected-volume preservation.
- A real browser used a 15-minute access JWT and 60-second refresh JWT. Projects still loaded after refresh expiry, proving access remained valid. Reload then made exactly one refresh request, received 401, cleared the HttpOnly cookie and local auth state, reached `/login`, and a second reload made no refresh attempt. The expected refresh 401 was the only console error. Mongo session count changed from one to zero; the disposable account was removed and ordinary 15m/7d development readiness was restored.

This bounded local presented-session cleanup path is **Implemented**; overall authentication and Phase 15 remain **Experimental**. It is lazy cleanup of one correctly presented expired session, not background sweeping or cleanup without valid Origin/CSRF. The newer [two-tab Chromium/Web Locks slice](output/verification/production-auth-cross-tab-live.md) serializes supported-browser mutations, but no-Web-Locks, legacy-client, crash, and broader browser/replica races remain outside that claim. Early access revocation, established-Socket expiry, all-session logout, token-family compromise handling, reset/email verification/MFA, key rotation, multi-replica behavior, clock-skew matrices, and a real remote browser also remain incomplete. See [live evidence](output/verification/production-auth-refresh-expiry-live.md).

## 2026-10-26 access-JWT expiry and browser recovery — Experimental

- Access JWTs now carry an explicit `type: access` claim and are accepted only with the configured access key, issuer, audience, HS256 algorithm, and expiry. Refresh JWTs remain `type: refresh`; production validation requires distinct access and refresh signing keys, closing refresh-as-bearer confusion even if a token is presented to HTTP or Socket.IO authentication.
- `JWT_EXPIRES_IN` and `JWT_REFRESH_EXPIRES_IN` use a canonical positive integer plus `s`, `m`, `h`, or `d`. Access lifetime is bounded to 1 second–24 hours and refresh lifetime to 60 seconds–30 days. The production environment preflight and both Compose manifests enforce/pass these values.
- Disposable production-Compose nonce `cf101dbf7cc5` issued a four-second access JWT, proved the declared cryptographic lifetime, accepted it before expiry, rejected it naturally with exact `401 Token expired`, recovered through one cookie/CSRF rotation, and accepted the successor. Logout revoked refresh but deliberately did not revoke the already issued access token; that token remained valid only until its signed expiry and was then rejected. Exact cleanup and persistent-volume preservation passed.
- A real browser waited for natural expiry, navigated to Projects, observed one protected 401, one refresh 200, and one successful retry. Access and CSRF values rotated, no refresh token entered browser storage, reload remained authenticated, and sign-out plus reload remained signed out. The browser console recorded the expected 401 resource error from the deliberate expiry test; no persistent authentication failure remained. The disposable account was removed exactly and the normal development lifetime configuration was restored.

This bounded local expiry/recovery critical path is **Implemented**; overall authentication and Phase 15 remain **Experimental**. Access JWTs are not revoked early on logout, the access JWT and non-secret CSRF proof remain browser-readable, and the later refresh-expiry slice proves only lazy cleanup of a correctly presented expired session. A newer bounded two-tab Chromium/Web Locks path is also Implemented, but background sweeping, all-session logout, token-family detection, reset/email verification/MFA, key rotation, no-Web-Locks/broader-browser/multi-replica behavior, live Socket.IO expiry, and a real remote browser remain incomplete. See [live evidence](output/verification/production-auth-expiry-live.md).

## 2026-10-26 browser refresh-cookie and CSRF transport — Experimental

- Browser login and registration now put the seven-day refresh credential in an exact `__Host-kfive-refresh` cookie (`HttpOnly; Secure; SameSite=Strict; Path=/`, no Domain) and return only the access JWT plus a token-bound CSRF proof to JavaScript. Legacy JSON refresh tokens remain available to explicit non-browser clients.
- Cookie refresh and logout require the explicit cookie transport header, an exact allowed `Origin`, the cookie, and the current HMAC-derived CSRF proof. Refresh retains MongoDB compare-and-swap rotation, rotates both cookie and CSRF proof, and rejects predecessor replay without clearing a newer cookie. Same-tab bootstrap/interceptor refreshes are single-flight; a logout epoch waits for an earlier rotation and blocks later refresh starts and stale continuations.
- Final disposable production-Compose nonce `fb7dda12a7d9` passed the legacy and cookie API contracts after concurrency, stale-response, CSRF-validation, and diagnostic-redaction fixes, with exact resource cleanup and preservation of all known persistent volume identities.
- A post-fix real browser registered through the Compose frontend, proved no refresh token in `localStorage`, recovered coherently after an invalid access-token fixture and backend restart, then signed out, cleared the cookie, and stayed signed out after reload. Two transient Socket.IO errors occurred during the intentional backend restart and recovered; no persistent authentication error remained. The disposable account was removed exactly.

The bounded local browser refresh-cookie critical path is **Implemented**; overall authentication remains **Experimental**. The short-lived access JWT and non-secret CSRF proof still reside in `localStorage`; active XSS can act as the user and invoke same-origin refresh. Later slices prove natural access expiry/recovery, presented expired-session cleanup, and two-tab Chromium/Web Locks coordination, but not early access revocation. All-session logout, token families, reset/email verification/MFA, key rotation, no-Web-Locks/broader-browser/multi-replica and real remote-browser matrices remain incomplete. See [live evidence](output/verification/production-auth-cookie-live.md).

## 2026-10-25 production TLS/domain edge acceptance — Experimental

- Added a create-new, mode-0600 TLS configuration renderer that validates the full production environment, exact HTTPS origin/DNS-shaped hostname, regular non-symlink certificate/key paths, private-key permissions, SAN/key match, current validity, and at least seven days of remaining certificate validity.
- The operator-managed Nginx template uses only the fixed validated origin for redirects, rejects unknown HTTP hosts and TLS SNI, limits TLS to 1.2/1.3, disables tickets, emits one bounded HSTS/header policy, preserves streaming/Upgrade behavior, and replaces rather than extends untrusted forwarding state.
- Disposable nonce `0e4f5acb3002` passed strict private-CA/hostname TLS, hostile Host/SNI rejection, exact CORS, authenticated provider discovery and structural SSE, forwarding-spoof rate limiting (`401` five times then `429`), same-container backend/proxy restart, Mongo chat persistence, unchanged volume identities, hardened edge-only topology, explicit external readiness supervision, exact record/resource cleanup, and preservation of all pre-existing volume identities.

This is an **Experimental same-host TLS/proxy protocol proof**. It does not prove public DNS, a publicly trusted certificate, ACME issuance/renewal, browser PKI, Internet/WAN behavior, a clean remote host, a real external provider, or laptop independence. See [TLS operations](docs/TLS.md) and [live evidence](output/verification/production-tls-live.md).

## 2026-10-25 production Compose hybrid acceptance — Experimental

- A nonce-isolated production-Compose run used local MongoDB/Redis/ChromaDB and five local persistent volumes with an independently managed, authenticated OpenAI-compatible protocol fixture attached only to provider egress. Runtime reported `hybrid`, classified the provider `remote`, classified all three stores `local`, and exposed no addresses or generated secrets.
- Structurally parsed SSE proved the exact remote marker and provider/model. Stopping the exact fixture produced 503 model discovery and a durable zero-output `CHAT_PROVIDER_UNAVAILABLE` result with no start/delta or Ollama provider event. Restarting the same container restored inference.
- MongoDB/backend restart preserved the user, conversation success/failure history, Hybrid classification, post-restart inference, and all five volume identities. Only frontend published a loopback port; all other services and the hardened external fixture published none.
- Exact database record cleanup and ownership-gated container/network/volume/image cleanup passed. Every pre-existing Docker volume identity remained unchanged. Final post-security-review live nonce: `fe1b34161855`.

This is an **Experimental same-host Hybrid protocol cell**, not a remote-host, hostile-tenant, real-provider, TLS/WAN, cross-host persistence, provider-governance, multi-replica, or laptop-independence proof. See the [acceptance matrix](docs/DEPLOYMENT_ACCEPTANCE_MATRIX.md) and [live evidence](output/verification/production-hybrid-live.md).

## 2026-10-25 production authenticated-read floor — Experimental

- A disposable production-Compose project executed 24 excluded warmups followed by exactly 240 authenticated `GET /api/v1/user/profile` requests through the loopback frontend at concurrency 12 with keep-alive. Every response returned HTTP 200, the registered user ID/email, and no password or refresh-token fields. Prometheus success, all-status, and duration-count deltas were exactly 240.
- Final nonce `343f5e35553b` recorded p50 23.21 ms, p95 29.98 ms, p99 31.56 ms, maximum 34.78 ms, and 495.47 requests/second, passing predeclared p95 ≤750 ms, p99 ≤1,500 ms, and throughput ≥20 requests/second floors. Backend process RSS grew 4,853,760 bytes and heap used grew 3,410,880 bytes; both snapshot growth and absolute ceilings passed.
- The backend remained running without OOM under its enforced 1-GiB/2-CPU/192-PID, read-only, capability-dropped limits. Two burst-adjacent Docker samples observed at most 88,436,899.84 bytes and 12 PIDs; these are sampled values, not instantaneous peaks, and CPU samples are observational only.
- Backend restart then passed dependency readiness, login returned the same user ID, and an authenticated profile read succeeded. All five disposable volume identities remained unchanged; exact cleanup removed project resources and verifier-labelled images while preserving the six known `kfive-ai_*` volume identities.

This is an **Experimental single-host, single-user, warm-cache authenticated Mongo-read burst floor**, not a production SLO or sizing result. It excludes sustained/cold-cache and mixed workloads, writes, uploads, queues, AI/streaming/GPU, multi-user fairness, multiple replicas, TLS/WAN/remote-host behavior, failover, and horizontal scaling. The disposable backend raised its request limit to 1000; default production throttling was not load-tested. [Detailed evidence](output/verification/production-performance-live.md).

## 2026-10-24 authentication and dependency hardening — Experimental

- Passwords are constrained to 8–72 UTF-8 bytes at route, model, and comparison boundaries so bcrypt cannot silently accept distinct over-limit inputs. Access and refresh inputs are bounded before cryptographic parsing, issued JWTs have unique IDs, and malformed/untrusted refresh tokens do not cause database writes.
- Registration and login atomically retain at most ten hashed refresh sessions. Refresh rotation verifies refresh-only claims and uses a MongoDB compare-and-swap update, making a stored refresh token one-use when requests race. Logout atomically revokes the supplied refresh token.
- Disposable production-Compose acceptance nonce `d413b7c4f4fc` rejected a 74-byte password without persisting its account, capped registration plus twelve logins at ten sessions, rejected an evicted oldest login token, returned exactly one 200 and one 401 for simultaneous reuse, refreshed the winner after a backend restart, then returned 401 after logout. Exact fixture cleanup passed and known `kfive-ai_*` volume identities were unchanged.
- Exact Axios 1.18.0 → 1.20.0 and Multer 2.2.0 → 2.5.0 upgrades plus compatible lockfile resolutions reduced `npm audit --omit=dev` from 2 high / 8 moderate to 0 high / 8 moderate (0 critical). The eight remaining moderate findings are in Tailwind/PostCSS, React Router, and BullMQ/UUID paths and require separately reviewed range/major changes.

This is the historical bounded **Experimental backend/API session slice**, not complete authentication or production certification. Its browser cookie/CSRF, natural access-JWT expiry/recovery, and presented expired-refresh cleanup gaps are addressed by newer 2026-10-26 implementations above. Early access revocation, background expired-session sweeping, reset/email verification/MFA, all-session or token-family revocation, key rotation, multi-replica/remote behavior remain unproved. Existing accounts whose passwords exceed 72 UTF-8 bytes require a reset. [Historical evidence](output/verification/production-auth-live.md).

## 2026-10-24 production Compose backup/restore — Experimental

- Added trusted-host, maintenance-mode `production:backup` and create-new-only `production:restore` commands for one coherent application set: a logical gzip MongoDB archive plus quiesced Redis persistence, ChromaDB storage, and uploads. Secrets and logs are excluded.
- The private versioned bundle records exact artifact sizes/SHA-256 hashes and datastore images. Restore stages artifacts from no-follow descriptors, bounds artifact/member/expanded sizes, rejects unsafe paths and non-regular archive entries, requires a different empty Compose project and prefix, post-verifies unique volume ownership, and rolls back only its token-labelled new volumes on failure.
- A disposable two-project drill destroyed the exact source volumes, restored into fresh volumes, and recovered the same account, exact dataset bytes, Redis state, and a raw Chroma record before and after datastore/backend restarts. Corruption failed before mutation; a foreign sentinel was preserved; known `kfive-ai_*` volume identities were unchanged; cleanup left no fixture objects.

This is an **Experimental** offline, same-host/same-datastore-image recovery path—not hot backup, signed/encrypted off-host retention, cross-version migration, remote DR, Kubernetes/observability recovery, RAG relationship proof, or queued-work replay safety. Review restored Redis queues before starting workers. [Detailed evidence](output/verification/production-backup-restore-live.md).

## 2026-10-24 local-kind NetworkPolicies — Experimental

- Added default-deny ingress/egress to both application and observability namespaces, with explicit edges for the loopback Traefik routes, frontend/backend, private datastores, Prometheus, Grafana, Loki, Alertmanager, the fixed subsystem prober, Fluent Bit, and the separately opt-in Datadog output.
- DNS is limited to CoreDNS selectors and the pinned `10.96.0.10/32` Service address. Fluent Bit now derives bounded pod/container identity from log tags with `Use_Tag_For_Meta On`; it has no Kubernetes API token, ServiceAccount, Role, or RoleBinding.
- The hardened live verifier used healthy canaries in both namespaces and a foreign namespace. It denied all nine private targets three times per canary with explicit remote denial sentinels and heartbeat checks, while declared edge, datastore, scrape, dashboard, log, and alert paths remained functional. Cleanup removed every canary and preserved the application Secret UID and all PVC UIDs.
- Independent review found and fixed two verifier false-positive/cleanup defects: denial probes no longer treat `kubectl exec` failures as policy success, and Alertmanager cleanup explicitly removes its temporary Secret mount before deleting the Secret. Datadog verification now correlates path, marker, credential, and gzip in one delivery and asserts exact collector restoration.
- Post-review Datadog, Loki, alerting, static manifest, and Kubernetes API dry-run regressions passed. The disposable-cluster result and boundaries are recorded in [the NetworkPolicy evidence](output/verification/network-policies-live.md).

This is a single-node kindnet proof, not production or tenant isolation. Label selectors can be impersonated by principals that may create/relabel pods, Traefik remains intentionally reachable at the edge, and the opt-in Datadog policy permits collector TCP/443 to any destination because standard NetworkPolicy cannot select an FQDN. Remote/multi-node CNI proof, FQDN-aware egress, Kubernetes/observability recovery, broader security/performance review, and the real remote-host/provider acceptance cell remain Planned; the newer bounded same-host Hybrid cell is recorded above. Phase 15 is therefore **Experimental**.

## 2026-10-22 production Compose foundation — Experimental

- Added a standalone six-service production topology for frontend, backend, benchmark worker, MongoDB, Redis, and ChromaDB. Only the frontend publishes a host port, bound to loopback by default; application and data networks are internal, while provider egress is separated from the edge.
- Added fail-closed preflight for a private mode-0600 environment file. It requires an explicit remote/hybrid mode, HTTPS public origin and CORS entries, an authenticated HTTPS remote provider, distinct non-placeholder JWT secrets, URL-safe datastore credentials, and digest-pinned images.
- Added stable named volumes, bounded resources/PIDs/log rotation, restart policies, a database-scoped Mongo `readWrite` application user, non-root application images, read-only application filesystems, dropped capabilities, `no-new-privileges`, and an operator script that validates, renders, pulls, starts with health gates, and never removes data.
- TDD contracts cover invalid/valid configuration, topology, host-port boundaries, persistence names, service limits, and lifecycle safety. An isolated acceptance overlay uses a private authenticated OpenAI-compatible fixture and no host Ollama dependency.
- A real browser traversed frontend proxy → authenticated API → provider discovery → streaming chat and received `REMOTE_PROVIDER_VERIFIED`. MongoDB/backend restart retained the account. A complete container/network teardown without `-v`, followed by recreation over the same five named volumes, returned the identical user id. This proves Mongo identity persistence and volume-object preservation, not written-data recovery for Redis, ChromaDB, uploads, or logs. The exact disposable conversation/user and all test volumes were then removed.
- Live acceptance found and fixed an edge-network defect: a frontend attached only to an internal network had a configured port binding that Docker could not publish. The verified manifest now attaches only the frontend to a separate non-internal edge network.
- Compatible lockfile refreshes and exact Axios/Multer upgrades removed the production tree's critical/high findings. The current `npm audit --omit=dev` result is 8 moderate, 0 high, and 0 critical; Tailwind/PostCSS, React Router, and BullMQ/UUID paths remain explicit follow-up work, so this is not a clean-security claim.
- Independent merge-gate review caught an ignored production template, overly narrow proxy trust, overwritten HTTPS forwarding, and incomplete Docker context exclusions. TDD contracts now keep the safe template trackable while excluding private `.env.*` files from build contexts; production requires the exact outer TLS proxy → frontend → backend two-hop chain, while the HTTP-only acceptance harness explicitly uses one hop.

This is a bounded **Experimental foundation**, not completed remote deployment. That historical acceptance used local mutable images/internal HTTP and did not prove immutable registry artifacts, a real provider tenant, remote host, DNS/TLS, recovery, migration, failover, or laptop independence. The separate 2026-10-24 slice above later proved only same-host/same-datastore-image application recovery. The host Docker daemon also failed every exec-based healthcheck because AppArmor profile application returned `operation not permitted`; real HTTP/auth/provider paths ran, but target-host health-gated startup must be rerun on a functioning daemon. [Detailed evidence](output/verification/production-compose-live.md).

## 2026-09-30 independent subsystem reachability — Experimental

- Added a dependency-free, fixed-target prober for MongoDB TCP, Redis TCP, and ChromaDB's HTTP heartbeat. It accepts no target or query input, follows no redirects, exposes no credentials or raw diagnostics, and emits exactly three fixed-cardinality success series from a private ClusterIP service.
- Added a private Prometheus scrape, the `KFiveSubsystemUnavailable` rule with a 30-second hold, and an **Independent subsystem probes** Grafana panel. The hardened tokenless pod is non-root, read-only, capability-dropped, seccomp-constrained, probe-covered, and resource-bounded.
- A disposable-kind lifecycle scaled only ChromaDB to zero, observed only the Chroma probe fail and the alert fire, restored ChromaDB, observed all three probes recover and the alert clear, and retained the ChromaDB PVC UID. Public access to prober metrics was denied and the application health route recovered.
- Real Chrome rendered MongoDB, Redis, and ChromaDB as **Available** with zero firing alerts. All Prometheus and Loki datasource calls returned 200; the only console error was Grafana's known anonymous-user star request returning 401.

This proves shallow, independent local reachability and one subsystem alert lifecycle, not authentication-aware transactions, datastore correctness/performance, provider or worker health, or remote monitoring. NetworkPolicy isolation was absent in this historical run and is superseded by the 2026-10-24 local-kind slice above. Observability remains **Experimental**. [Detailed evidence](output/verification/subsystem-probes-live.md).

## 2026-09-30 private Alertmanager notification delivery — Experimental

- Added Alertmanager 0.29.0 to the opt-in local-kind observability overlay. Prometheus targets only its private ClusterIP service; Alertmanager has no Traefik route, Ingress, Kubernetes API token, RBAC, or gossip listener.
- The committed configuration has a bounded 24-hour state claim and a null receiver, so the default profile performs no outbound notification egress. The pod is non-root, read-only, capability-dropped, seccomp-constrained, probe-covered, and resource-bounded.
- A disposable verifier refuses non-baseline or pre-existing harness state, creates a private hardened receiver with a generated bearer credential in a transient Secret, and temporarily routes only `KFiveBackendUnavailable` to its exact in-cluster address.
- Live acceptance held Alertmanager offline while the backend rule fired, restored it, received the authenticated firing notification, restored the backend, and received the resolved notification with the same fingerprint. It then restored the exact null configuration, removed every receiver resource, retained the Alertmanager PVC UID, and reconfirmed the healthy backend and inactive rule.
- The Prometheus/Grafana restart-persistence verifier passed with Alertmanager enabled, followed by a second full firing/resolved delivery run.

This proves local Alertmanager outage recovery and authenticated protocol delivery to a private test receiver. It does not configure a real pager, email/chat receiver, TLS, escalation, inhibition/silence policy, remote monitoring, or production on-call acceptance. NetworkPolicy isolation was absent in this historical run and is superseded by the 2026-10-24 local-kind slice above. Observability remains **Experimental**. [Detailed evidence](output/verification/alertmanager-live.md).

## 2026-09-30 bounded subsystem and GPU telemetry — Experimental

- Added fixed-cardinality backend-process availability metrics for MongoDB and Redis plus cached, single-flight GPU probing. Scrapes remain successful when GPU probing fails; unavailable states use a fixed reason and device count zero while per-device VRAM/utilization/temperature series are omitted.
- Available GPU samples are validated and capped at eight numeric indices. Names, UUIDs, drivers, raw messages, errors, users, projects, runs, URLs, and credentials are never metric labels or values.
- Closed a confidentiality defect found by the independent security audit: HTTP metric and request-log paths now use static mount allowlists plus matched route templates. All 404s collapse to `/not-found`, unsafe/unmatched shapes collapse to `/unknown`, and raw path/query values no longer enter Prometheus or ordinary request/error logs.
- Added **Subsystem availability**, **GPU probe availability**, **GPU VRAM utilization**, and **GPU temperature** panels. A fresh disposable-kind run proved MongoDB/Redis at 1, CPU-only backend GPU unavailability with `nvidia-smi-not-found`, no fabricated per-device series, private `/metrics`, and Prometheus/Grafana restart persistence.
- Real headless Chrome rendered both dependency states as **Available**, the GPU probe as **Unavailable**, and VRAM/temperature as **No data**. All datasource queries returned 200; the only console error was the known anonymous Grafana star request returning 401.

This is backend-process telemetry, not deep datastore or queue metrics and not physical GPU acceptance. Independent Chroma reachability and one subsystem rule are covered by the newer slice above; provider/worker reachability, queue depth/latency, kube-state metrics, DCGM/device runtime wiring, a controlled GPU workload, broader alerts, and remote monitoring remain Planned. Observability remains **Experimental**. [Detailed evidence](output/verification/subsystem-gpu-metrics-live.md).

## 2026-09-30 optional secret-backed Datadog log forwarding — Experimental

- Added a separately opt-in `k8s/observability-datadog` overlay. The default observability profile remains Loki-only and has no Datadog Secret dependency.
- The opt-in collector reads `DD_API_KEY` from the externally created `kfive-datadog` Secret, uses TLS and gzip for the real Datadog intake, retains the existing Loki sink, and bounds retries plus queued storage. No credential is committed or rendered into a ConfigMap.
- Added `kind:up:datadog`, which validates a private `.env` key and creates the Secret from a mode-0600 temporary file without printing it. The live verifier refuses to replace any pre-existing Secret or receiver resource.
- A disposable-kind private-receiver run proved authenticated gzip delivery to `/api/v2/logs`, dual delivery of the same structured marker to Loki, ClusterIP-only receiver exposure, and unconditional restoration of the default collector. The current tokenless collector has no Kubernetes API credential or RBAC with which to read the Secret. A sentinel run also proved the pre-existing Secret UID remained unchanged on refusal.
- Teardown testing exposed Docker-daemon restart recreating the still-mounted socket directory as an empty host-root mode-0755 path. A red/green lifecycle regression keeps normal validated cleanup before node deletion, refuses every foreign state, and permits only an exact owned-node/read-only-mount recovery before removing that exact empty orphan.

This proves the collector contract without sending logs to an external service. No real Datadog tenant, account acceptance, retention, billing, regional endpoint, legal/privacy policy, or remote-cluster path was tested. The slice and overall observability remain **Experimental**. [Detailed evidence](output/verification/datadog-live.md).

## 2026-09-29 local alert evaluation and dashboard visibility — Experimental

- Added a Prometheus `KFiveBackendUnavailable` rule with a 30-second hold, critical/component labels, operator annotations, and coverage for both a failed scrape and a missing/stale target series.
- Added a scoped **Firing alerts** Grafana stat panel. Prometheus remains ClusterIP-only; the browser reaches alert state only through the existing loopback Grafana datasource proxy.
- A disposable-kind verifier loaded the healthy rule, safely scaled only the backend deployment to zero, observed the alert firing, restored the backend in an unconditional cleanup path, observed the rule return inactive, and confirmed the application health route recovered.
- The existing Prometheus/Grafana restart-persistence gate passed after the change. A real headless Chrome session rendered all four dashboard panels and the recovered alert count of zero; datasource calls returned 200 and the only console error was the known anonymous Viewer star request returning 401.

This slice proves local rule evaluation and dashboard visibility, not notification delivery. Alertmanager, receivers/escalation, inhibition/silencing policy, notification retry/deduplication, SLO burn-rate rules, subsystem/GPU rules, remote monitoring, and production on-call acceptance remain Planned. Observability remains **Experimental**. [Detailed evidence](output/verification/alerting-live.md).

## 2026-09-28 restart-persistent searchable local logging — Experimental

- Added private single-binary Loki 3.7.8 with TSDB v13/filesystem storage on a protected 2 GiB claim, 24-hour compactor retention, bounded ingestion/line/query settings, disabled analytics and automatic label discovery, and a tokenless hardened pod.
- Fluent Bit now sends only `kfive` namespace records to Loki with the fixed low-cardinality `job`, `namespace`, and `container` labels. The current collector derives namespace, pod, container, and Docker id from the log tag and has no Kubernetes API token or RBAC; this supersedes the original pod-only Role design.
- A clean disposable-kind verifier proved structured marker search through Grafana, unchanged PVC identity and historical search after Loki restart, buffered delivery across a temporary Loki outage, resumed collection after Fluent Bit replacement, private ClusterIP-only exposure, and absence of authorization/query canaries after later backend and Traefik ingestion watermarks.
- The canary exposed Traefik retaining raw query strings in `RequestPath`; a failing manifest contract now requires that access-log field to be dropped. Backend logs retain normalized paths without query strings.
- A real Chromium session rendered the bounded 100-line **KFive application logs** panel alongside both metrics panels. An initial 1,000-line/5-second panel caused Grafana OOM kills; the verified 100-line/10-second panel plus 192/768 MiB request/limit completed sustained refreshes with zero restarts. The only console error was the known anonymous Viewer star request returning 401.
- Final regressions passed the logging persistence/outage gate, Prometheus/Grafana restart persistence, and the authenticated frontend/Socket.IO/model/Phi3 chat/bridge/Mongo core verifier.

This is **restart-persistent searchable local logging**, not production durability. Kind deletion, node/PV loss, backup/restore, multi-replica Loki, authenticated tenant isolation, TLS, secure erasure, hard byte-based retention, remote storage, and remote-cluster proof remain unverified. Local-kind NetworkPolicies were verified separately on 2026-10-24. Observability stays **Experimental**. [Detailed evidence](output/verification/loki-live.md).

## 2026-09-24 local-kind Argo CD GitOps — Experimental

- Added a pinned and SHA-256-verified Argo CD 3.5.3 bootstrap plus separate, non-overlapping infrastructure and application `Application` resources. AppProjects restrict the exact repository, cluster, namespaces, and resource kinds and blacklist Secret management.
- A disposable private Git server supplied an isolated snapshot at an exact commit without exposing a host port or copying the working tree's `.git` metadata. Infrastructure synchronized first with automated self-heal and pruning disabled; application resources synchronized second with self-heal and bounded pruning enabled.
- A clean live kind run proved exact-revision sync, application canary creation/pruning, replica self-heal, application-controller and repository-server restart recovery, and a final `Synced/Healthy` state. Five PVC UIDs and the externally created Secret UID/content hash remained unchanged.
- Replaced Traefik's Kubernetes provider and cluster-wide API access with tokenless static file-provider routes. Live frontend/readiness routing and the authenticated Socket.IO/model/chat/restart/persistence core verifier passed through the Argo-managed cluster.
- Focused results passed: GitOps contracts 6/6, Kubernetes contracts 5/5, observability contracts 4/4, Bash/Node syntax, both Kustomize renders, and `git diff --check`. The opt-in observability overlay was then reapplied to the Argo-managed cluster; Prometheus/Grafana restart persistence and Fluent Bit structured parsing/restart collection passed with the tokenless static routes.

Argo CD is **Experimental**, not Complete. The verified scope is a disposable single-node local-kind profile using a private temporary Git source. Remote Git credentials, remote or multi-node clusters, production TLS/SSO/RBAC, controller isolation, immutable application image digests, disaster recovery, and promotion/rollback policy remain unverified. [Detailed evidence](output/verification/argocd-live.md).

## 2026-09-23 local-kind observability — Experimental

- Added an opt-in `kfive-observability` overlay with pinned Prometheus 3.14.0 and Grafana 13.2.2, private services, persistent claims, bounded retention/resources, probes, non-root/read-only security contexts, a private backend scrape, and one provisioned two-panel KFive dashboard.
- Added bounded backend HTTP/process metrics. Query parameters and authorization values are excluded, normalized path series have a fixed overflow cap, and public `/metrics` remains routed to frontend HTML rather than the internal exporter.
- Fixed cross-namespace Traefik discovery and Grafana 13.2 immutable startup behavior. Plugin auto-updates and administration are disabled; the bundled Prometheus datasource registered and queried successfully without writable image paths.
- The full opt-in kind lifecycle exited 0. The live verifier passed Prometheus target/query checks, retained an exact historical sample across Prometheus restart, retained non-provisioned Grafana PVC state across Grafana restart, and revalidated the datasource/dashboard after both restarts.
- A real Chromium session rendered **KFive Overview**, **Backend request rate**, and **Backend resident memory** through Traefik with zero `No data` panels; both Prometheus panel queries returned HTTP 200. The anonymous Viewer session's optional star request returned a benign 401.
- The original slice added Fluent Bit 5.1.2 with namespace-scoped pod-only RBAC, nested JSON parsing, Kubernetes metadata, bounded ephemeral buffering, read-only host log mounts, and local stdout output. That historical backend/Traefik marker, scope-denial, exposure, and collector-replacement acceptance passed; the current collector is tokenless and tag-derived as documented above.
- Focused results: observability manifests 4/4, Kubernetes manifests 5/5, backend app 5/5, backend build, Bash syntax, Kustomize rendering, and `git diff --check` passed.

This 2026-09-23 slice established metrics and local log parsing. Later slices supersede its stdout-only logging, collector RBAC, alerting, broader telemetry, Datadog, and NetworkPolicy limitations. Real Datadog SaaS acceptance, production-durable remote storage, TLS, and remote monitoring remain Planned. [Detailed evidence](output/verification/observability-live.md).

## 2026-09-23 Code Lab critical re-verification — Complete

- Fixed and regression-tested the terminal cancellation/Mongo reconciliation race: a completed BullMQ result remains eligible for Mongo reconciliation instead of being overwritten during cancellation.
- Unified the real queue configuration across the API producer, heartbeat/cancellation client, worker, and worker health check. A live split configuration kept general Redis on database 0 and placed the heartbeat/job/result only in queue database 1.
- A production browser execution and active UI cancellation passed through frontend/API → Redis → worker → disposable Docker runtime → MongoDB. Exact run IDs, outputs, HTTP results, Redis/Mongo checks, cleanup, and the zero-error browser console check are recorded in [the acceptance evidence](output/verification/code-lab-critical-live-2026-09-23.md).
- Restarted both API and worker; browser reload and history detail retained the successful and cancelled records unchanged.
- Focused results: backend 38/38, worker 30/30, frontend Code Lab 5/5; backend/worker builds and `git diff --check` passed.

The supported Python/JavaScript Code Lab path remains **Complete**. This does not expand the claim to additional languages, immutable runtime-image digests, or public multi-tenant certification.

## 2026-09-22 local kind core — Experimental

- Added the `kfive`/`kfive-observability` namespaces and bounded manifests for MongoDB, Redis, ChromaDB, backend, frontend, Traefik, private services, persistent claims, ConfigMaps, external Secret injection, probes, resources, labels, and non-root/read-only security contexts.
- Replaced the firewall-blocked host TCP bridge with a route-allowlisted Unix-socket bridge. The socket path has no TCP Service/EndpointSlice, rejects symlinks/foreign ownership and unsafe cleanup, validates the exact read-only kind bind mount, and survived a real bridge restart from the backend pod.
- A clean live run passed frontend/readiness routing, Socket.IO polling, registration, authenticated model discovery, real `phi3:latest` streaming, bridge restart, MongoDB/backend restart, same-id login persistence, and exact fixture cleanup. Six pods were Ready and five PVCs Bound.
- Focused regressions passed: 3 socket-directory lifecycle tests, 5 rendered-manifest/script contracts, 12 bridge tests, Bash syntax, Kustomize rendering, and the independent live verifier.

Kubernetes/Traefik are now **Experimental**, not Complete. The original browser tool could not resolve `kfive.local` because the documented local host mapping was absent, so that run made no kind application-browser-rendering claim. Code/document/AI workers, GPU access, TLS, portable storage and backup, multi-node/remote operation, and broader feature persistence remain unverified or Planned. Default-deny local-kind policies were verified later on 2026-10-24; observability and Argo CD have separate bounded Experimental slices. [Detailed evidence](output/verification/kind-core-live.md).

## 2026-09-21 Workflow production acceptance — Implemented single-replica fixed-text slice

- Fixed terminal cancellation versus delayed Mongo reconciliation, case-normalized run identifiers/leases, provider timeout classification, startup orphan recovery, canonical timeline ordering, non-buffered SSE, and UI polling to the terminal server state.
- The UI now exposes **Cancel run** only after SSE supplies the durable run id; before that it shows disabled **Starting…**. New definitions exclude embedding-only models.
- Real production-browser run `6ab1681ddd440a87811252d5` succeeded through local Ollama and persisted output `WORKFLOW_SUCCESS_92126`. Run `6ab16837dd440a87811252e9` was cancelled through the real UI with the ordered `created → started → cancel requested → cancelled` timeline.
- Final redeployed-edge run `6ab16f5940f6fd4df740509d` visibly transitioned **Starting… → Cancel run → cancelled**. After restarting the backend, the browser recovered that exact Mongo-backed run id/status. Exact cleanup removed its disposable run, workflow, and user and confirmed zero residual records.
- Focused verification passed: 4 backend suites / 33 tests, 4 frontend files / 18 tests, backend and frontend production builds, deployed frontend health, and real browser cancellation/restart persistence. An independent read-only blocker audit returned PASS.

The local workspace-scoped single-replica fixed `Input → Prompt → LLM → Output` path is **Implemented**. Overall Workflows remain **Experimental** because general nodes, project/archive and second-owner live acceptance, distributed coordination, remote providers, Kubernetes, and live bound testing remain incomplete. [Detailed evidence](output/verification/workflow-live.md).

## 2026-09-21 Agent Runtime production acceptance — Implemented single-replica slice

- Fixed terminal cancellation versus delayed Mongo reconciliation, case-normalized execution leases/identifiers, provider timeout classification, startup orphan recovery, ordered timelines, non-buffered SSE proxying, and UI polling to the canonical terminal cancellation state.
- Fixed Agent model selection so embedding-only models cannot be selected for new chat runs; new Agents safely use the validated provider default unless the user explicitly selects a chat-capable model.
- A real production browser run `6ab16197859c35a0c874ac4a` streamed through the authenticated proxy and local Ollama, persisted as `succeeded`, and returned exactly `BROWSER_AGENT_SUCCESS_92126`. A second real UI run `6ab161e3859c35a0c874ac7c` was cancelled with the **Cancel run** control and persisted the ordered `created → started → cancel requested → cancelled` timeline.
- After restarting the backend, a fresh browser reload reopened both exact Mongo-backed history records and the successful output. All disposable runs and the Agent were then deleted through the UI; exact Mongo cleanup removed the one test user and confirmed zero residual Agents/runs/users for that fixture.
- Focused verification passed: 5 backend suites / 37 tests, 4 frontend files / 21 tests, backend and frontend production builds, deployed frontend health, and the real browser run/cancel/restart path.

The verified local single-replica Agent Runtime path is **Implemented**. Overall Agents remain **Experimental**: tools and approvals are deliberately absent, execution/cancellation coordination and retention admission are process-local, and distributed/remote/Kubernetes paths are not verified. [Detailed evidence](output/verification/agent-live.md).

## 2026-09-21 stored PDF/OCR to Knowledge/RAG — Experimental

- Added an owner-scoped, idempotent `POST /api/v1/knowledge/sources/from-document` path and an **Add to Knowledge** action for completed stored PDF/PNG/JPEG documents. The browser sends only `documentId`; the backend derives identity, project scope, content, page count, and OCR provenance from MongoDB. A unique partial index prevents duplicate sources for the same owner/document.
- Reliable form-feed page boundaries are preserved in Chroma metadata and returned as page references. Mismatched boundaries fail safely without invented page numbers. Retrieved owner/scope/source/document/page metadata is checked against MongoDB before use.
- The real production path passed: browser/API → isolated PDF/OCR processor → MongoDB document → Ollama embeddings → ChromaDB → Ollama answer → page-aware result. The live API verifier also passed repeat-ingestion idempotency, second-owner denial, and cleanup.
- After restarting MongoDB, ChromaDB, the document processor, and backend, all services became healthy and a real browser query returned HTTP 200 with `ORCHID PAGE TWO 92126` and `page 2`. The temporary source/vector and document were then deleted.
- Focused checks passed: 4 backend suites / 49 tests, 2 frontend files / 17 tests, backend/frontend production builds, backend/frontend image builds, and the live verifier.

Knowledge/RAG remains **Experimental**. Indexing is synchronous and capped at 64 KiB/64 chunks; there is no crash-recovery worker, pagination/quota, reindex control, reranking, DOCX/repository ingestion, or remote/Kubernetes proof. A Knowledge source is an independent snapshot and must be deleted separately from its originating Document. [Detailed evidence](output/verification/document-rag-live.md).

## 2026-09-21 isolated OCR ingestion — Experimental

- Added bounded English OCR for validated PNG/JPEG images and text-empty scanned PDFs through the opt-in Document Processor. The backend streams stored bytes to the separately configurable `OCR_SERVICE_URL`, persists text/page count plus an `ocrApplied` marker in MongoDB, and exposes the text only through the owner-scoped detail route.
- Tesseract and Poppler run outside the API process with fixed executable arguments. Images are signature/dimension/pixel checked; scanned PDFs are metadata/encryption/page checked and rendered one page at a time. Input, raster, page, output, timeout, and single-job limits apply, and per-job temporary files are removed.
- Live API verification passed a 1,681,857-byte PNG, JPEG, and raster-only PDF through the production port-3002 proxy, processor/Tesseract/Poppler, and MongoDB, including second-user denial and cleanup. A real production browser PNG upload displayed `KFIVE BROWSER OCR 92126`; after restarting backend and processor, browser reload displayed the same Mongo-backed OCR result.
- Focused verification passed: 11 processor tests with 96.80% line, 80.95% branch, and 88.89% function coverage; 30 backend document/config tests; 4 frontend transport/Nginx tests; backend/frontend production builds; processor/backend/frontend image builds; and the deployed live verifier. The production Nginx config was inspected with its 52 MiB multipart allowance and bounded 95-second upstream timeouts. Container inspection confirmed UID 1000, read-only root, 512 MiB RAM, 1 CPU, 64 PIDs, no published port, internal-only networking, Tesseract 5.3.0, and empty processor temp state.

This is an OCR ingestion slice, not completion of Document Studio. It is synchronous, English-only, and limited to one processor job, 25 MiB inputs, 25 PDF pages, 25 million image pixels/10,000 pixels per side, and 1 MiB extracted text. The bounded stored-document-to-RAG path above now consumes persisted OCR text, but searchable PDF output, queues/progress/cancel/crash recovery, batch OCR, broader document AI, and authenticated/TLS remote OCR remain Planned or unverified. The browser acceptance document/account remain as restart-persistence evidence. [Detailed evidence](output/verification/ocr-live.md).

## 2026-09-20 isolated PDF text extraction — Experimental

- Added an opt-in, separately containerized PDF text processor. The backend streams only validated PDFs to its fixed `/extract` contract; Poppler runs outside the API process with a non-root user, read-only root filesystem, isolated 64 MiB tmpfs, no published port, an internal-only Compose network, and CPU/RAM/PID/time/page/input/text limits.
- PDF uploads persist owner/project-scoped extracted text and page count. List responses omit text and storage details; an owner-scoped detail endpoint supplies text only for completed records. Project state is revalidated under the shared mutation lease before an upload is published.
- Live API verification passed upload → processor → Poppler → Mongo detail/list → deletion. A real production browser upload displayed the exact extracted marker, then displayed it again after restarting both backend and processor and reloading the UI.
- Fixed the production Nginx proxy retaining a removed backend container address: API and Socket.IO targets now re-resolve through Docker DNS. After deploying the fix, backend replacement without frontend restart retained proxy access and the complete extraction verifier passed again.
- Relevant checks: 4 processor tests passed; 26 backend document/config tests passed; the focused Nginx regression passed; backend/frontend production builds and all three Docker images passed before deployment. Actual container inspection confirmed non-root/read-only/384 MiB/32 PID/no-host-port settings and empty processor temp state after extraction.

This is a verified PDF text-extraction slice, not completion of Document Studio. The newer bounded OCR ingestion and stored-document-to-RAG slices are Experimental; searchable scanned-PDF output, conversion/compression, preview/thumbnails, batch processing, and broader document AI remain Planned. The browser acceptance document and dedicated test account are retained as persistence evidence. [Detailed evidence](output/verification/document-extraction-live.md).

## 2026-09-20 Code Lab critical acceptance — Complete

The currently supported Python/JavaScript execution path is **Complete** against the requested critical acceptance checks. This supersedes its Experimental critical-path status below; additional languages and broader master-platform features are not included in this claim.

- Fixed terminal cancellation versus delayed Mongo reconciliation; regression verifies the successful output survives cancellation and subsequent reconciliation.
- Unified BullMQ and heartbeat/cancellation Redis selection (`QUEUE_REDIS_URL` then `REDIS_URL`), including worker health check and Compose configuration.
- Production browser run `6aaf711cc2305ff93acf6541`: HTTP 202, succeeded, stdout `CODE-LAB-E2E:persist-20260920`, exit 0. Redis worker result and Mongo record matched.
- Production UI Stop on active run `6aaf7141c2305ff93acf655f`: HTTP 200, cancelled, captured `CANCEL-STARTED`; Redis and Mongo matched.
- Restarted production `backend` and `code-runner`; browser reload returned HTTP 200 history and reopened both saved outputs/statuses unchanged.
- Relevant regressions: 38 backend tests passed across codeRunService, codeRunReconciler, redis, queues; runner Redis configuration/healthcheck test files passed; backend and runner builds passed. Existing container isolation tests were not duplicated for this acceptance slice.

Deployment remains opt-in via `--with-code-lab`; it is currently enabled locally. The dedicated acceptance account and its three test runs remain available as verification records. This is not a public multi-tenant security certification.

## 2026-09-19 Code Lab queue integration verification

- Re-ran runner unit tests and all eleven disposable-container scenarios successfully.
- Added and executed `scripts/verify-code-queue-live.cjs`: real Redis/BullMQ dispatch to the runner and Docker succeeded; queue result survived a graceful worker restart; cancellation propagated and cleaned up. Disposable Redis was removed; application services/data were untouched.
- This historical queue-only check did not prove authenticated API/browser or MongoDB history behavior and identified a terminal-cancellation reconciliation race plus split Redis configuration. Both findings and the missing critical-path verification were resolved by the 2026-09-20 acceptance entry above. [Queue evidence](output/verification/code-queue-live.md).

## 2026-09-19 Code Lab runner live verification

- Fixed read-only-rootfs source delivery without host mounts or weakening isolation; bounded source arguments feed fixed Python/JavaScript bootstraps. Native stdin and main-module behavior were verified in actual containers.
- Eleven live scenarios passed: Python input, module semantics, Unicode/chunking; JavaScript input/module semantics; stderr/exit status; timeout; output limit; OOM; filesystem/network/identity isolation; process pressure; cancellation. Actual resource configuration and executor cleanup were checked per scenario.
- Runner build/lint and 29 unit tests passed in this historical source-only slice. The later 2026-09-20 acceptance completed authenticated browser-to-queue/history execution and restart persistence; immutable runtime pinning and broader languages remain follow-up scope. Deployment stays default-disabled. [Evidence](output/verification/code-runner-source-delivery.tdd.md).

## 2026-09-18 PDF duplication deployment

- Frontend-only rebuild/deployment passed; the healthy container serves the exact browser-tested PDF bundle. Proxied readiness and service-worker artifact checks passed, with existing persistent volumes preserved.
- Duplicate Pages is Implemented as a browser-local structural operation. Rechecked 24 PDF tests and coverage thresholds passed; wider Document Studio remains Experimental.
- Open `http://127.0.0.1:3002/app/files?tool=duplicate`. Select pages to add one adjacent copy of each; repeated selections add no additional copies. Historical pending-deployment notes below are superseded. [Evidence](output/verification/pdf-duplicate.tdd.md).

## 2026-09-18 PDF duplicate browser verification

- Isolated production preview passed invalid-page rejection/recovery and a real Blob download for `3,1,1`. Independent reopening verified six pages in order `1,1,2,3,3,4` with preserved dimensions/rotations. No user records or PDFs changed; browser session was synthetic and API traffic blocked.
- Added `scripts/verify-pdf-duplicate-output.cjs`. Deployment remains pending; the operation stays Experimental. [Evidence](output/verification/pdf-duplicate.tdd.md).

## 2026-09-18 PDF duplicate source slice — Experimental

- Added Duplicate Pages to the source utility and command palette: one adjacent copy per selected page, original untouched, duplicates in the selection ignored, 500 output pages maximum.
- TDD RED/GREEN executed: four new failures for missing implementation, then 24 PDF tests passed. PDF utility coverage: 87.97% lines/statements, 85.89% branches, 100% functions. Browser download verification and deployment remain pending. [Evidence](output/verification/pdf-duplicate.tdd.md).
- Full frontend regression: 129 tests passed; production build and lint passed. Run `npm run test:pdf --workspace frontend` to reproduce PDF coverage verification.

## 2026-09-18 PDF reorder deployment

- Frontend-only Compose rebuild succeeded. The healthy deployed frontend's PDF bundle SHA-256 matches the browser-tested artifact exactly; served worker files match the local build and proxied API readiness passes. Preserved existing data volumes.
- Expression-based Reorder Pages is now Implemented as a browser-local structural utility. Document Studio remains Experimental; thumbnails/drag reorder and isolated processing are not implemented. Recheck passed all 20 PDF tests and coverage thresholds.
- Open **PDF Utilities → Reorder Pages** at `http://127.0.0.1:3002/app/files?tool=reorder`; include every source page once. Historical pending-deployment entries below are superseded by this result. [Evidence](output/verification/pdf-reorder.tdd.md).

## 2026-09-18 PDF reorder browser verification

- Isolated production-preview browser passed missing/duplicate rejection, recovery and real Blob download. Independent reopening confirmed four pages in order `4,2,1,3`, dimensions/rotations and unchanged source geometry. Synthetic browser-only session with blocked API traffic; not an authentication/backend E2E test.
- Added `scripts/verify-pdf-reorder-output.cjs` for generated-fixture/output verification. The narrow local reorder path is verified; container deployment remains pending, so the source operation stays Experimental for now. [Evidence](output/verification/pdf-reorder.tdd.md).

## 2026-09-17 PDF reorder slice — Experimental

- Added strict page reordering in the PDF utilities and command palette: every page must appear exactly once; output is a new download. Existing extract/rotate/delete selection behavior is preserved.
- TDD: three new tests failed for missing implementation, then all 20 PDF tests passed. Generated output was reopened to verify order, rotation and unchanged input bytes. PDF utility coverage passes 80% thresholds; all 125 frontend tests passed.
- Browser download E2E and deployment remain pending, so this operation is not marked Implemented. Thumbnails and drag reordering remain planned. See [evidence](output/verification/pdf-reorder.tdd.md).
- Frontend production compilation and lint passed. Verification commands: `npm run test:pdf --workspace frontend`, `npm run test --workspace frontend`, `npm run build:frontend`, `npm run lint:frontend`.

## 2026-09-17 security follow-up

- Axios deployment follow-up: rebuilt and started frontend/backend with the host-Ollama override and preserved volumes. All six baseline containers are healthy; deployed backend resolves Axios 1.18.0 and readiness returns HTTP 200. Served worker artifacts match the tested local build. Read-only browser smoke loaded landing and login pages with zero console errors/warnings (an autocomplete advisory remains). This does not verify authenticated Chat/upload journeys or unconfigured Code Runner/Document Processor/OCR services.

- Axios runtime update: frontend/backend now pin 1.18.0; current root audit is **38 findings / 0 critical / 17 high**, with no Axios finding. Added real HTTP provider streaming/cancellation regression and frontend auth-refresh/multipart transport tests; 21 provider tests and 122 frontend tests passed. Container rebuild and browser regressions for this update remain pending.
- Final Axios verification: full backend **73 suites / 487 tests passed**; all three production builds and root lint passed. New transport tests exercise real loopback HTTP for provider streaming and controlled adapters for frontend requests, not full browser E2E.

- Root tooling follow-up: locked `concurrently -> shell-quote` updated to 1.10.0; three targeted regression/smoke tests passed and are included in root `npm test`. Full-root audit now reports **39 findings / 0 critical** (18 high, 19 moderate, 2 low). This supersedes the historical critical count for the current source dependency graph, not existing container images. No full-platform security or completion claim.
- Verification rerun: full root test command passed (710 passed, 3 notebook integration cases skipped); all three production builds and root lint passed. Backend parallel Jest emitted a worker teardown warning; frontend build retains a large Chat chunk warning.
- Backend serial open-handle diagnostic subsequently passed all 486 tests with no handle report after allowing temporary local socket binding; the initial sandbox-only `EPERM` failure is documented in the triage report. Parallel teardown warning was not reproduced, not claimed fixed.

- Deployment follow-up: frontend-only Compose build succeeded; HTTP worker-artifact verification passed against the tested local build. Existing stopped services were restored using preserved volumes. Legacy cache migration takes effect when the new worker activates. Broader container-build audit reports 30 findings / 1 critical, distinct from the frontend-scoped audit below; further triage remains required.

- Frontend-scoped npm audit reduced from 32 findings / 2 critical to **29 findings / 0 critical** after matched Vitest/coverage updates and scoped nested Prism correction. **17 high findings remain**; no clean-security claim.
- Removed authenticated remote API response caching and added a legacy-cache migration that preserves unrelated caches. Real preview-browser activation verified cleanup using synthetic entries; no real user cache data was used in testing.
- **120 frontend tests passed**, lint/build passed, PDF coverage thresholds passed. Remaining dependency remediation and post-deployment Chat/auth/upload browser regression checks are pending. See [triage and evidence](docs/SECURITY_TRIAGE_2026-09-17.md).

## 2026-09-17 PDF deletion slice

- Follow-up frontend-only Docker build/deployment succeeded and the container is healthy. Deployed PDF bundle SHA-256 matches the production-preview browser-tested artifact exactly. Delete Pages is now Implemented as a structural browser utility; Document Studio remains Experimental. The build reported 33 dependency advisories (2 low, 11 moderate, 17 high, 3 critical), requiring separate reachability/version triage; no production-security certification is implied.

- Coverage follow-up resolved the missing plugin with a version-matched development dependency and lockfile update. `npm run test:pdf --workspace frontend` passes 17 tests and enforced 80% thresholds (90.25% lines/statements, 85.4% branches, 100% functions for the PDF utility only). Full frontend regression: **112 tests passed**; lint passed. The preceding missing-plugin limitation below is historical.

- Added Delete Pages utility and command-palette entry. The new PDF preserves retained-page order/rotation and does not overwrite the original. All-page deletion is rejected; UI starts with an empty selection and warns this is not secure redaction.
- Executed RED/GREEN tests using generated PDFs and reopened outputs. Frontend production build and lint passed. Production-preview browser download was independently reopened and verified (two retained pages, correct dimensions/order/rotation, original four-page fixture preserved). Coverage measurement is blocked by missing `@vitest/coverage-v8`; no coverage claim. Docker deployment remains pending after npm download timeout; the original frontend container was restored and disposable QA accounts removed. See [TDD evidence](output/verification/pdf-delete.tdd.md).

## 2026-09-17 host Ollama connection

- **Live browser RAG passed:** registration, TXT selection/indexing, ready 384-dimensional embeddings, correct cited answer/source excerpt, source survival after reload, unknown response for absent information, and fixture deletion. Independent Mongo/Chroma checks confirmed zero fixture sources/vectors; the disposable account was removed. [Evidence and limits](output/verification/rag-browser-2026-09-17.md). PDF/OCR ingestion, GPU and remote operation remain unverified by this test.

- Added opt-in Linux Compose bridge using a restricted Unix socket, with no new TCP listener or changes to host Ollama binding. Backend and workers retain normal container networking. See [setup and security boundary](docs/OLLAMA_HOST_BRIDGE.md).
- Executed model listing, real `all-minilm:22m` embeddings (384 dimensions), and completed streamed `phi3:latest` inference from the deployed backend through the bridge. Ollama remained bound to `127.0.0.1:11434`; bridge inspection confirmed UID/GID 1000, read-only root filesystem, dropped capabilities and 96 MiB limit.
- Backend verification: **72 suites / 486 tests passed**; build and lint passed. Bridge: **11 tests passed**, including output bounds, disconnect cancellation, request limits, redirect denial and concurrency release. Bridge tests now participate in root `npm test`.
- Configured this host's installed `all-minilm:22m` embedding model explicitly in its ignored `.env`. No credentials or existing data were changed. These results do not establish GPU use, remote deployment, or browser ingestion/query completion.
- Follow-up restart: Docker Hub DNS timed out during rebuild. Existing verified images started successfully with preserved volumes; backend provider health/model listing and embedding configuration passed after restart. Added and executed `scripts/kfive-up.sh --with-host-ollama --no-build` for local-image startup. This is not a successful fresh rebuild claim.

## 2026-09-16 RAG lifecycle follow-up

- Real standalone loopback API integration passed with host Ollama `all-minilm:22m` (384-dimensional embeddings) and `phi3:latest`: correct cited answer, refusal to invent missing information, source references, owner/project boundaries, archive guards, Mongo reconnect/server reopen persistence, recovery, and vector cleanup. `scripts/verify-rag-live.cjs --allow-live-test` reproduces it using isolated fixtures. Those fixtures were removed; the small embedding model remains installed. This is not production Compose routing, browser inference, GPU, or process-crash proof.
- Fixed mixed-case ObjectId divergence between MongoDB and case-sensitive vector metadata/collection hashes.
- Recheck project state under the shared in-process mutation lease before creating indexing metadata and publishing ready sources. Archive/delete during indexing triggers cleanup and failed metadata instead of ready publication.
- Indexing-source deletion now returns a structured `409 RAG_SOURCE_BUSY`; refreshed server archive state controls the Knowledge page's mutation buttons and banner.
- Added owner-scoped deleted-project knowledge recovery with fail-closed scope validation, read-only recovery UI, and vector-before-metadata deletion. A live synthetic-fixture browser/API/MongoDB/ChromaDB test passed archive protection, recovery discovery, second-user rejection, full stop/start persistence, and selected-owner deletion preserving another owner's vectors. Disposable accounts and fixture data were removed; this is not an AI ingestion/query test.
- Chat choices now exclude explicitly non-chat models while retaining unknown legacy metadata. Smart routing explains when a reported preference does not support chat instead of claiming it is absent.
- Verification: backend **71 suites / 468 tests passed**, frontend **18 files / 107 tests passed**, all lint targets passed, and frontend/backend production Compose builds and startup passed. Automated lifecycle regressions use controlled provider/vector implementations; they do not prove live embeddings or distributed concurrency safety.
- Normal deployment diagnosis: embedding model configuration remains unset; the backend's configured Ollama connection failed, while host Ollama was active on loopback only. No deployment AI/network configuration was changed. Production browser/Compose ingestion-query E2E, pagination/quotas, and indexing crash reconciliation remain outstanding. See [RAG](docs/RAG.md).

The dated baseline below records the preceding verification run, not updated totals for this follow-up.

Documentation updated: 2026-09-15. Phase 9, Phase 10, and Phase 11 source verification plus live local Notebook Mode, Chat durability, Project Rooms, browser PDF, Dataset Lab, Model Benchmark, and Repository Analyzer slices are included below; remaining gaps stay explicit.

## Phase 0 result

The initial repository was not operational: both production builds failed, both test commands had zero tests, lint had no configuration, four backend models were missing, production alias resolution was broken, Compose referenced missing build files, and documentation claimed unverified production readiness. The full evidence is in [docs/AUDIT_PHASE_0.md](docs/AUDIT_PHASE_0.md).

## Phase 1 stabilization result

Completed in this slice:

- Restored frontend and backend builds.
- Added User, Conversation, Document, and Agent models.
- Added typed local/hybrid/remote environment validation and canonical `MONGODB_URL` support.
- Added shared AI provider selection with explicit no-fallback errors; Ollama was the initial adapter and Phase 2 records the current provider set.
- Added request IDs, exact CORS allowlisting, liveness, readiness, and dependency-specific states.
- Fixed Redis/BullMQ URL handling and graceful queue/database shutdown paths.
- Added owner scoping to chat/agent HTTP and Socket.IO paths.
- Hashed stored refresh tokens and constrained JWT verification.
- Replaced shell command construction in document conversion with argument-array execution and time/output limits.
- Fixed frontend API contracts, same-origin routing, SSE fragmentation, false health indicators, and fabricated voice responses.
- Removed the unsafe Code Studio route from the shipped UI.
- Rebuilt Compose and Dockerfiles around non-root multi-stage images and explicit secrets.
- Added guarded local lifecycle scripts.

## Verification

| Command/check | Result |
| --- | --- |
| Production builds | Passed: frontend/backend Compose builds and Code Runner TypeScript build |
| Test-script components, executed separately on 2026-09-15 | Passed: 617 checks plus 3 intentional image-only skips (101 frontend across 18 files, 445 backend across 71 suites using `npm test -- --runInBand`, 6 Code Runner, 65 passed/3 skipped notebook-runtime checks); not a single root `npm test` invocation |
| `npm run lint` | Passed |
| `bash -n setup.sh scripts/*.sh test-auth.sh` | Passed |
| `docker compose --env-file .env.example config --quiet` | Passed |
| Production backend module load | Passed with test environment |
| `npm audit` (rerun 2026-10-24) | 32 total advisories remain: 4 critical, 13 high, 13 moderate, 2 low; production-only results are recorded separately below, so this is not a clean-tooling claim |
| `npm audit --omit=dev` (rerun 2026-10-24) | 8 production-tree advisories remain: 0 high, 8 moderate, 0 critical; advertised fixes require separately reviewed dependency-range or major changes |
| Docker image build | Passed on the user host for frontend, backend, benchmark/notebook workers, and both notebook image targets; the image test stage runs all 68 runtime checks |
| Local Compose health/persistence | Frontend, backend, MongoDB, Redis, ChromaDB, and benchmark worker rebuilt and started; Notebook run/history, Chat timeout/Stop records, Project/document/Dataset data, a completed Benchmark, and Repository Analyzer reports passed restart/reload persistence checks |
| GPU access | Failed capability check; driver unavailable to this environment |

## Known limitations

The Notebook Mode authenticated MongoDB/Redis/Docker path is live-verified through both its API and real browser UI. Chat's strict input boundary, provider-timeout persistence, explicit Stop/cancellation, safe terminal messages, provider/model/latency display, and Mongo-backed reload path also passed in a real browser. The Project Room core lifecycle, second-user ownership boundary, project-document archive/restore behavior, restart persistence, and guarded deletion passed against the production Compose frontend/backend/MongoDB path. All three currently exposed browser PDF operations produced downloaded files whose bytes were independently reopened and checked. Dataset Lab's core CSV lifecycle and boundaries passed the same live stack. Model Benchmarks now has one successful real browser/provider/Redis/worker/Mongo six-call run plus cancellation, export, completed-run restart persistence, scope separation, and archive-guard evidence. Successful Chat token streaming through the standard host listener, early access revocation/reset/MFA and broader remote matrices, the full Socket.IO matrix, Code Lab host isolation, hostile Dataset resource tests, and the remaining Project/Document/Dataset features still require their own complete integration/E2E execution. The test baseline does not yet satisfy the master platform test matrix.

Next live priorities: prove the missing real remote-host/provider acceptance cell, add early access-revocation and background session-sweeping coverage, extend performance proof to sustained/mixed/multi-user workloads, make host Ollama reachable to Docker for successful Chat streaming, and immutable-lock Notebook Mode on an AppArmor-capable host. The bounded same-host Hybrid protocol cell is Experimental and recorded above.

## Phase 2 runtime/provider slice

Completed and locally verified in this slice:

- Added authenticated, secret-safe runtime topology at `/api/v1/settings/runtime`.
- Added provider health, model listing, and connection testing under `/api/v1/settings/providers`.
- Rebuilt Settings around backend-reported deployment mode, provider state, models, service locality, missing dependencies, and restart-required fields.
- Removed fake Settings persistence/delete actions and hard-coded Settings model data.
- Added exact configuration-missing messages for Code Runner, Document Processor, OCR, and ChromaDB.
- Buffered Ollama NDJSON across arbitrary network chunks and made malformed/truncated streams fail explicitly.
- Removed the API-process document-job stub. Uploads now persist one fixed processor-unavailable terminal state, and runtime topology never claims that an unused endpoint setting makes the missing adapter operational.

The provider-neutral request/stream contract, default-model/resource controls, cancellation, Ollama, OpenAI Chat Completions, Anthropic Messages, OpenAI-compatible, and custom-compatible adapters are implemented and unit-tested. Still required before Phase 2 is complete: schema-bearing structured-output contracts, safe live switching/persistence, external-provider opt-in smoke tests, and the live local Ollama Compose E2E. No provider fallback is performed.

## Phase 3 Core AI slice

Completed and locally verified in this slice:

- Added an authenticated provider-neutral model catalog and metadata API.
- Added streamed Ollama model pulls and explicit unsupported responses for providers that cannot manage installations.
- Added one-use, 60-second model deletion confirmations scoped to the authenticated user, provider, and model; only token digests are retained.
- Added an argument-array `nvidia-smi` probe with a three-second timeout and explicit missing-driver/tool/GPU/malformed states.
- Added deterministic smart routing for chat, coding, reasoning, document, RAG, repository, extraction, and workflow tasks.
- Smart routing stays within the configured provider, honors an installed preference, applies a conservative VRAM budget when measurements exist, and returns selection reasons.
- Added the Models page, live provider model choices in Chat, task selection, smart-routing controls, and visible provider/model decisions.
- Replaced Chat's whole-document, success-only save with an atomic request-id lease: the user turn is durable before inference and the assistant terminal record captures success, safe provider failure, timeout, output limit, cancellation, or stale-process interruption.
- Added exact 4,000-character/16-KiB prompt validation, a 1-MiB recent-context cap, 256-KiB output cap, 64-message document boundary, bounded summary pagination, actual provider/model/usage/timing metadata, safe errors, named SSE events, explicit Stop, and startup/periodic stale-generation recovery.
- Hardened the browser stream state machine against malformed JSON, event reordering, identity changes, duplicate/missing terminal events, early EOF, stale navigation, and old-request state races. Voice Assistant and Workspace now consume the same strict contract.

Focused Chat verification passes 21 service/model tests, 10 route tests, and 16 frontend DTO/SSE parser tests. A disposable real-browser account verified the 4,001-character rejection, direct provider timeout, explicit Stop, fixed safe messages, actual provider/model/latency display, Mongo persistence, reload persistence, and zero console errors; its account and conversation were removed afterward. Successful output tokens remain unverified because host Ollama is still bound to `127.0.0.1:11434`, which the backend container cannot reach. Model list/pull/delete, GPU measurement, successful Chat routing/streaming, and fixed-suite model benchmarks still need their target-host provider/GPU paths. Benchmark history is not yet a Smart Router input.

## Phase 4 Project Rooms slice

Completed and locally verified in this slice:

- Added an owner-scoped Project model with active/archive state, tags, descriptions, compound indexes, and a bounded 100-event activity history.
- Added validated create, list, read, edit, archive, restore, and delete APIs. Missing and cross-owner resources use the same `404` response.
- Added short-lived, one-use project deletion confirmations bound to the user and project; only token digests are retained in memory.
- Added a Projects page with real lifecycle actions and visible activity.
- Added server-validated project context for chat conversations, documents, and agents. Archived projects are readable but reject new or mutating project work with `PROJECT_ARCHIVED`.
- Added project-filtered compound indexes for conversations, documents, and agents.
- Replaced the legacy mocked Agent edit with an owner-scoped validated API and replaced simulated Agent execution with the real authenticated SSE stream and cancellation.
- Added `PATCH` to the exact CORS method policy used by project and agent edits.
- Reconciled the selected Project Room from canonical reload results, and added accessible names to icon-only lifecycle controls.
- Serialized project-document deletion with project archive/restore mutations. Archived document deletion returns `PROJECT_ARCHIVED` before storage or Mongo mutation; retained orphan documents remain cleanable after a non-cascading project deletion.

Automated verification covers schema validation, ownership boundaries, archived behavior, deletion token expiry/reuse, project filtering, upload cleanup, agent updates, frontend context parsing, CORS policy, builds, and lint. A production-Compose real-browser path additionally passed create/edit/tag/activity, selected-room reconciliation, project-document upload/list, application restart persistence, archive read-only/delete rejection, restore/delete, guarded project deletion/reload, one-use confirmation replay rejection, and direct plus forged-scope rejection for a second authenticated user. Project Rooms remain **Experimental** because export/import, cascade/orphan policy across every associated resource, and the complete associated-feature matrix are not implemented or live-verified.

## Phase 5 Code Lab slice

Completed and locally source-verified in this slice:

- Added an authenticated, owner/project-scoped Code Run API and persistent run history for Python 3.12 and JavaScript 22.
- Added a real Code Lab UI with runtime availability, source/stdin, run/stop, bounded status polling, manual refresh, stdout/stderr, exit/duration and reported runner diagnostics. It never evaluates code in the browser or backend process.
- Added a dedicated BullMQ broker which creates disposable runtime containers through structured Docker CLI arguments. User programs receive no Docker socket, host mount, network, capabilities, or root user and have fixed CPU, RAM, PID, temporary-storage, output, and execution-time limits.
- Added cancellation, timeout/output/OOM states, safe cleanup, a credential-safe Redis heartbeat, missed-event replay, periodic stuck-run reconciliation, runner-result identity validation, and label-scoped stale-container cleanup.
- Added the disabled-by-default `code-lab` Compose profile. Startup validates the exact socket group and refuses to pull runtime images during a request.
- Removed fabricated Workspace AI output, fake document upload progress/context actions, unsupported social-login controls, and false demo credential guidance.

This earlier source-only assessment is superseded by the 2026-09-20 acceptance entry above: the supported Python/JavaScript critical path is **Complete**. Immutable runtime digest selection, additional languages, and public multi-tenant certification remain outside that scoped completion claim. Broker access to a Docker daemon is privileged infrastructure access; a dedicated or rootless daemon is recommended.

## Phase 6 Document Studio slice

Completed and locally source-verified in this slice:

- Replaced the broad File Actions mock with three real browser-local PDF utilities: ordered merge, selected-page extraction, and selected-page rotation.
- Added strict PDF filename/media/signature checks; 25 MiB per-file, 75 MiB aggregate, 10-file, 500-page, and 100 MiB output limits; encrypted/malformed handling; ordered page-expression parsing; and stable actionable error codes.
- Tests generate real PDFs, execute each operation, reload every output with `pdf-lib`, and verify page order/count/rotation, caller-byte immutability, selection rules, and limit/error branches.
- PDF inputs remain in the browser and results download locally. The UI states that outputs are not persisted to Documents or Projects, uses indeterminate processing rather than invented percentages, and revokes result object URLs.
- File metadata, type, count, and per-file/aggregate byte bounds are checked before any content read; inputs are read sequentially. Page expressions are length/token bounded, unexpected failures map to a fixed public error, and download names are normalized and stripped of path/control characters.
- The UI explicitly warns that structural transformations do not sanitize active PDF content and that generated files remain untrusted.
- Removed unsupported Office/image conversion tiles, search entries, and the disconnected Resume Actions route from shipped navigation.
- Disabled native LibreOffice/Poppler execution in the backend API. `/api/v1/documents/convert` now returns authenticated `503 DOCUMENT_PROCESSOR_UNAVAILABLE` without multipart/native parser middleware.
- Document list responses do not expose internal paths, filenames, extracted content, user IDs, or raw processor errors. PDF uploads use the opt-in isolated processor and owner-scoped detail endpoint; unsupported/unconfigured processing retains an explicit unavailable state. Failed DB creation cleans uploaded files; deletion is owner-scoped, blocks active processing, validates upload-root containment, and uses asynchronous cleanup.

The six-operation browser-local PDF utility surface plus the isolated PDF text-extraction and bounded OCR-ingestion slices are verified as described above. Overall Document Studio remains **Experimental**. Server conversion, searchable PDF output, PDF preview/thumbnails, compression, images, watermark/page numbers, batch jobs, OCR queues/progress/cancel, and Office conversion remain Planned. Untrusted native PDF/OCR processing remains outside the backend process.

## Phase 7 Knowledge / RAG slice

Completed and locally source-verified in this slice:

- Added a distinct `AI_EMBEDDING_MODEL`; the chat model is never substituted for missing embedding configuration.
- Added a bounded ChromaDB 0.4.24 client for heartbeat, collection, upsert, query, and owner-filtered deletion with strict response validation and fixed, non-leaking errors.
- Added owner/workspace/project-scoped metadata, synchronous UTF-8 TXT/Markdown ingestion, normalized overlapping chunks, batched embeddings, partial-vector cleanup, and explicit provider/model/dimension/chunking mismatch errors.
- Added retrieval with both Chroma owner/scope filters and post-retrieval validation against ready MongoDB source records. Raw Chroma distance is returned; no fabricated relevance score is produced.
- Treats retrieved content and source labels as untrusted prompt data, rejects control characters in labels, and returns source markers and bounded excerpts derived by the backend.
- Added a Project-aware Knowledge page with exact dependency failures, UTF-8 file validation, bounded refresh, archived read/query behavior, retrieved-source inspection, and no fabricated availability.

Status now skips provider discovery when the embedding model is absent or embeddings are unsupported; otherwise discovery shares a five-second deadline. On 2026-09-15 the live status endpoint reported reachable ChromaDB and explicit missing embedding configuration, without a provider probe. That request and a persisted Repository Analyzer report fetch completed together in 33 ms; this is not an ingestion/query benchmark.

Knowledge/RAG remains **Experimental**. The TXT/Markdown path and bounded stored PDF/OCR snapshot path have now executed against real MongoDB, ChromaDB, Ollama embeddings/generation, browser UI, deletion, and service restart persistence. DOCX ingestion, reranking, repository knowledge, background indexing/recovery, pagination/quotas, reindex controls, remote/Kubernetes proof, and conversational RAG memory remain Planned or unverified. See [docs/RAG.md](docs/RAG.md).

## Phase 8 Repository Analyzer slice

Completed and locally source-verified in this slice:

- Added authenticated, owner/project-scoped create, list, detail, status, and guarded deletion APIs for deterministic ZIP reports.
- Added a project-aware Repository Analyzer page with bounded ZIP prechecks, exact evidence views, explicit full-report loading, JSON export, archived-project read-only behavior, and stale-request protection.
- Added strict in-memory ZIP admission and parsing limits: 10 MiB upload, 2,000 entries, 25 MiB declared uncompressed data, 5 MiB per entry, 100:1 compression ratio, bounded paths/manifests/dependencies, two concurrent analyses, two uploads per minute, and a 15-second timeout.
- Rejects encrypted, multi-volume, nested-archive, traversal/absolute/backslash/control/ambiguous/colliding/symlink/device archives; reads only selected bounded `package.json` manifests and verifies their CRC32. It never extracts files, runs code or package scripts, installs dependencies, writes repository contents, or performs network access.
- Stores only bounded analysis metadata/evidence and package-script names, never uploaded ZIP bytes, complete file contents, script commands, credential-bearing dependency specifications, owner IDs, or internal database fields in public responses.
- Workspace and project histories are disjoint. A separate owner-scoped `?scope=orphaned` recovery view lists reports from deleted projects for reading, export, and deletion; mixed or invalid scopes fail closed.
- Fixed the multipart part-count boundary that rejected a ZIP plus name and project ID, wrapped-repository GitHub CI detection, and stale archived-project controls. Publishing/deleting reports shares the in-process project mutation lease and rechecks project state; ObjectId case is normalized so equivalent IDs cannot acquire separate leases.
- Added a 100-report per-user retention cap with authenticated deletion to recover capacity.
- Added strict deterministic 50-item pagination across workspace, exact-project, and deleted-project recovery histories, so all 100 retained reports remain reachable without deleting newer reports.

Production-Compose browser verification completed on 2026-09-15: workspace/project ZIP uploads returned 201, exports worked, archive refresh disabled mutations, workspace/project lists stayed disjoint, and a second user received 404 for a foreign report. A traversal ZIP returned 400. Reports survived restart; after deleting the disposable project, its recovery-view report could still be listed, opened, exported with an identical checksum, and deleted. Only disposable test users/projects/reports were cleaned up; report exports were retained as evidence.

Repository Analyzer remains **Experimental**. Pagination, bounded classic-ZIP end discovery, child-process availability isolation, dedicated non-root/network-disabled local/production Compose importer isolation, and selected concurrent near-limit/hostile target-host acceptance are implemented and verified. Broader fuzz/soak/production sizing, stronger cross-field response validation, and Kubernetes importer isolation remain pending. Project leases are not distributed. GitHub URL import, selected local directories, repository RAG, AI architecture analysis, and build/test execution remain Planned. See [docs/REPOSITORY_ANALYZER.md](docs/REPOSITORY_ANALYZER.md).

## Phase 9 Agent Runtime slice

Implemented in this source slice:

- Added a persistent, owner/agent/project-scoped `AgentRun` record with bounded prompt and output, provider/model/usage metadata, safe error states, timestamps, and a bounded lifecycle audit timeline.
- Added authenticated paginated run-list, detail, SSE execution, idempotent cancellation, and terminal-run deletion APIs. Startup and 30-second periodic reconciliation mark sufficiently stale active records `interrupted`; they do not resume them.
- Snapshotted the agent name, requested model, temperature, empty tool list, and system-prompt hash so later agent edits do not rewrite historical run metadata.
- Enforced safe UTF-8 prompt validation, output and history bounds, a runtime timeout, owner-scoped reads, archived-project read-only behavior, and guarded agent deletion so audit records are not orphaned.
- Added the browser history/detail/timeline view, 50-record pagination, confirmed terminal-run deletion, and a 500-retained-run owner cap.
- Kept the agent tool allowlist empty. Non-empty tool configuration is rejected and the provider request contains no tool definitions, so this slice performs no filesystem, command, network-tool, or third-party write actions.

The local single-replica Phase 9 runtime slice is **Implemented** after the production browser/provider/Mongo success, cancellation, deletion, and restart-persistence path passed. Overall Agents remain **Experimental**. The active-run registry, one-run-per-owner rule, execution lease, abort controllers, and count-then-create retention enforcement are held in one backend process; they do not coordinate multiple replicas, survive an in-flight restart, deliver cancellation across processes, or provide an atomic distributed quota. No approval layer is needed while tools remain disabled, but write-capable tools must not be added without server-enforced authorization, validation, audit, and consequence-appropriate approvals.

Run detail intentionally persists and returns the normalized prompt and generated output. Terminal-run deletion and a 500-run owner cap are present, but there is no age-based retention, bulk purge, redaction, or application-level encryption control, so prompts must not contain secrets. The target-host browser/configured-provider/MongoDB success, cancellation, terminal deletion, and completed-history restart paths passed on 2026-09-21; timeout remains regression-tested rather than live-accepted. See [docs/AGENTS.md](docs/AGENTS.md).

## Phase 10 Experimental Workflow slice

Implemented and production-browser verified as this deliberately fixed workflow:

```text
Input -> Prompt -> LLM -> Output
```

The Phase 10 contract is limited to:

- owner-scoped workflow definitions with server-validated optional project context;
- mutation and execution for active-project workflows, with archived-project definitions and run history read-only except that an already-active or orphaned run may be cancelled as a safe-shutdown action;
- provider-neutral SSE text generation whose output is always inert and is never executed;
- persistent bounded run summaries, owner-scoped detail, cancellation, lifecycle timelines, and explicit terminal-run deletion;
- 16 KiB input, prompt-template, and system-prompt limits, a 256 KiB output limit, the validated `AI_TIMEOUT_MS` provider deadline (30 seconds by default), a 100-definition and 500-run owner retention cap, pages of at most 50 summaries over at most ten pages, and at most 50 timeline events; and
- one process-local active workflow run per owner. Definition and run retention use non-atomic count-then-create checks that are not multi-replica quotas; Workflow and Agent leases are separate and do not form a shared GPU queue.

This is not a general workflow or automation engine. Tool, shell, code-runner, agent, RAG, Knowledge, document, PDF, OCR, repository, action, branching, loop, and arbitrary-node execution are outside this slice. Inputs, outputs, prompt templates, and system prompts are retained as application-readable plaintext, and each run snapshots the full definition including its template and system prompt; they must not contain secrets or regulated data.

Focused Phase 10 verification passes 33 backend tests and 18 frontend Workflow/model/transport/Nginx tests, both production builds, and the real local browser/Ollama/Mongo cancellation and restart-persistence path.

The local workspace-scoped single-replica fixed-text critical path is **Implemented**. Phase 10 overall remains **Experimental** until additional node types and the remaining project/archive, second-owner, live-bound, distributed, remote, and Kubernetes paths are implemented and exercised. See [docs/WORKFLOWS.md](docs/WORKFLOWS.md).

## Phase 11 Dataset Lab slice

Implemented in this source slice:

- Added authenticated, owner-scoped workspace/project CSV and flat-object JSON ingestion with server-validated immutable project association.
- Enforced 5 MiB source, separate 10 MiB derived-input/output, 10,000-row, 100-column, and 16 KiB UTF-8-cell limits, plus at most 50 preview rows and 500 characters per previewed string. The derived bound accounts for serialization and formula-escaping expansion.
- Added deterministic schema/type, missing-cell, duplicate-row, numeric, bounded category, IQR outlier, and bounded correlation analysis. Uploaded data is not sent to Python, a model, or another AI service.
- Persisted immutable originals in the backend uploads volume and owner/project metadata, analysis, bounded preview, checksums, and derivation relationships in MongoDB. API responses and private attachment downloads do not expose internal paths or generated filenames.
- Added explicit derived copies for string trimming, duplicate-row removal, missing-row removal, and CSV spreadsheet-formula escaping. Derivation never overwrites its parent; JSON scalar types are retained, and a parent with derived children cannot be deleted first.
- Enforced archived-project history behavior: datasets remain readable/downloadable, while upload, derivation, and deletion require an active project.
- Added a 100-record owner retention cap plus process-local upload admission and rate controls. The count-then-create quota is not atomic across concurrent requests or backend replicas.
- Fixed the Mongo workspace list filter so project records cannot leak into the workspace view, and made fresh backend project status override stale page context for mutation controls.
- Added proper accessible dialog semantics to the shared confirmation component used by Dataset deletion and other destructive flows.

Focused Phase 11 Dataset Lab verification passes 45 backend model/parser/service/route/project-mutation tests and 8 frontend contract tests.

Dataset Lab remains **Experimental**, but its core target-host path passed on 2026-09-05. Two real browser users exercised UI upload, deterministic analysis, exact original download, all four CSV transforms, independently hashed derived output, immutable parent/child lineage, parent deletion rejection, disjoint workspace/project lists, MongoDB/backend/frontend restart persistence, archived read/download with disabled UI mutations, direct `PROJECT_ARCHIVED` enforcement, second-user forged-scope plus direct record/download/derive/delete rejection, restore, dependency-ordered UI deletion, and project cleanup. Partial-write cleanup, disk-full behavior, exact live byte/row/column/cell/quota boundaries, hostile-input CPU/RAM behavior, JSON browser upload, charts, target selection, and ML task recommendations remain unverified or Planned. Original files, derived files, previews, and category values are application-readable to service, database, filesystem, and backup operators; deletion is not secure erasure and cannot remove prior backups. See [docs/DATASETS.md](docs/DATASETS.md).

## Phase 11 Model Benchmarks slice

Implemented in this source slice:

- Added authenticated workspace/project benchmark execution for immutable `chat-core-v1`: three fixed benign prompts, two sequential repetitions, six calls, and fixed generation parameters against the explicitly selected listed chat model.
- Added reconnectable provider-neutral SSE, explicit Mongo-first cancellation, bounded persistence, startup reconciliation, archived/deleted-project handling, and strict owner-scoped history/detail/deletion APIs. Disconnecting a browser does not cancel a durable run.
- Recorded measured per-call wall time, TTFT when observable, output bytes, provider-reported usage only, aggregate medians, total wall time, actual provider/model identity, and sanitized before/after GPU snapshots without UUIDs.
- Added a browser page with scope/archive awareness, model selection, six-call progress, stop/reconnect behavior, paged history, detail, compatible comparison, confirmed deletion, dependency-specific errors, and JSON export.
- Added a dedicated portless BullMQ worker with opaque-id jobs, attempts-one delivery, checkpointed calls, retained-job recovery, worker heartbeat, graceful shutdown, and a fenced renewable Redis global lease. Mongo revision/fence/owner compare-and-swap prevents stale mutations, and a partial unique Mongo index enforces one active run per owner.
- Enforced 16 KiB per call, 128 KiB per run, 180-second timeout, 100 retained runs per owner, 25 records per page over at most ten pages, and a 50-event timeline. Uncertain in-flight provider calls are interrupted rather than retried.

Focused Model Benchmarks verification passes 40 backend model/queue/lease/executor/worker/service/route tests and 6 frontend strict-contract tests. Provider-discovery deadlines add three separately focused backend tests. See the current repository-wide verification table above. The frontend build retains the pre-existing large-chunk warning; the 2026-09-15 serial backend run passed without the earlier worker teardown warning.

Model Benchmarks remains **Experimental**. On 2026-09-07 a real production-Compose browser run used listed `phi3:latest` through a temporary internal CPU-only Ollama service and completed 6/6 calls in 85.26 seconds. Redis dispatch, the dedicated worker, Mongo checkpoints/history, provider/model identity, six ordered results, TTFT/duration/output/token aggregates, a 16-event timeline, JSON export (SHA-256 `5cb45e272ac236dfbd7fe303201580477b21a3de088362bd6a164f1c9a0bf6bb`), and completed-run backend/worker restart persistence passed. A running workspace run cancelled at 0/6, a project run cancelled at 2/6, workspace and project histories stayed disjoint, and fresh archived-project status kept history readable while disabling creation/deletion. The default worker correctly reported GPU unavailable because it had no GPU grant. Standard host-Ollama reachability, two-success comparison, active queued/checkpoint/in-flight restart recovery, timeout/output-limit live paths, remote billing/cancellation, target-host GPU samples, cross-user isolation, retention limits, and multi-replica races remain unverified. Passing means operational completion, not answer correctness or model quality. Raw outputs and metadata remain application-readable and may persist in backups. See [docs/BENCHMARKS.md](docs/BENCHMARKS.md).

## Phase 11 Notebook Mode

The authenticated owner/project editor now connects to a durable run path. The browser exposes Run/Stop, dependency-specific availability, progress polling, verified inline output, bounded run history/detail, and confirmed terminal-run deletion. MongoDB owns immutable snapshots and lifecycle state; BullMQ carries opaque attempts-one jobs; a partial unique index allows one active notebook run per owner.

The opt-in portless broker alone receives Docker-daemon access. It creates a bounded network-disabled UID-10001 runtime, streams strict hash-checked input/output envelopes without host mounts, force-removes the runtime, and only then creates a distinct UID-10002 verifier that executes no notebook code and independently reconstructs canonical inert output, metrics, and artifacts. The worker has an expiring Redis lease/heartbeat, canonical cancellation polling, stale-transition compare-and-swap, label-scoped recovery, and a real two-stage startup canary. Lease/heartbeat loss interrupts rather than completes the current run.

Verification on 2026-09-02 passed all 68 runtime tests inside the image, 65/68 on the host with three image-only skips, focused worker lease-loss and missed-notification tests, and the then-current repository gate. The separately executed repository test components on 2026-09-15 total 617 passes plus the same three skips. A disposable authenticated API test through frontend port 3002 passed execution with exact stdout, distinct runtime/verifier image IDs, immutable snapshot identity, running-job cancellation, two-record history, backend-restart persistence, and cleanup. A separate Playwright browser test passed registration from `127.0.0.1:3002`, navigation, blank-notebook creation, edit/save to revision 2, isolated execution with `browser-notebook-result 42`, reload persistence, run deletion, notebook deletion, sign-out, and scoped account cleanup. MongoDB, Redis, ChromaDB, backend, frontend, and both workers were healthy afterward with no disposable notebook container left behind.

Notebook Mode remains **Experimental**, not production-certified. The CachyOS daemon reports seccomp but no AppArmor, so the live functional test explicitly used `NOTEBOOK_REQUIRE_APPARMOR=false`; the repository default remains fail-closed with AppArmor required. Runtime transitive dependencies/local tags are not digest-locked, artifact downloads and age-based retention are absent, only one worker is supported, and remote/Kubernetes/multi-tenant hardening is unverified. ML experiments, model training, Python/AI dataset transformations, and a general shared GPU queue remain Planned. See [docs/NOTEBOOKS.md](docs/NOTEBOOKS.md).
