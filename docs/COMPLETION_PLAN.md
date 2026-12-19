---
title: KFive AI completion plan
status: active
updated: 2026-12-19
---

# KFive AI completion plan

## Notebook heartbeat during stale recovery — 2026-12-19

Recovery now rechecks heartbeat expiry in the same MongoDB update that interrupts a run. Of three stale candidates, two renewed between selection and update, including one older record without a heartbeat. Both retained their running status and owner slot. The expired run was interrupted exactly once and a repeat scan changed zero records. Build, lint and eight Notebook run service tests passed. The drill used disposable MongoDB and no running kernel. [Verification](../output/verification/notebook-heartbeat-race.json).

## Notebook cancellation during finalization — 2026-12-19

In disposable MongoDB, the API recorded cancellation after the worker read a verifying run and before the worker attempted completion or interruption. Both interleavings ended with one cancelled event, no executed notebook or error, and the owner slot released. The fallback update requires the matching worker, active slot and cancellation revision. Backend build, lint and ten worker tests passed. This checks persisted state transitions; executing-kernel takeover remains open. [MongoDB result](../output/verification/notebook-cancel-race.json).

## Notebook queue startup gate — 2026-12-19

The BullMQ Notebook worker starts consuming only after Redis confirms ownership during readiness publication. A queued fixture stayed waiting when the startup heartbeat was held, the lease changed hands, and the old worker failed its readiness check. The successor token survived. The separate expiry and stale-resume checks passed again. A Redis client emitted a connection-closed diagnostic during shutdown. The backend build and lint passed. The test used a controlled canary and did not execute notebook cells. [Verification](../output/verification/notebook-startup-queue-gate.json).

## Notebook worker Redis takeover — 2026-12-18

In a disposable Redis/BullMQ run, a healthy Notebook worker excluded a second process. Suspending the owner past its lease expiry allowed a successor to start. The resumed process reported lost authority and the successor retained its lease and heartbeat. Graceful successor shutdown removed both keys. Readiness publication now checks ownership atomically in Redis. The run used a controlled startup canary and no queued jobs. A Redis client emitted a connection-closed diagnostic during shutdown. In-flight notebook takeover and enforcing-host execution remain open. [Takeover result](../output/verification/notebook-redis-takeover.json).

## Notebook worker lease-loss handling — 2026-12-18

Startup cleanup and canary execution now receive the worker's cancellation signal. Once the worker observes lease loss, cleanup checks that signal before each subsequent container removal. If shutdown or lease loss arrives while a run claim is pending, the worker records an interruption before launching the executor. The backend build, lint and 23 focused worker/executor tests passed. The regressions use simulated lease loss and Docker operations. Live Redis expiry and two-worker takeover remain open.

## Notebook effective AppArmor check — 2026-12-18

When AppArmor is required, the broker now checks the executing process profile in both the runtime and verifier containers before transferring input. It requires docker-default in enforce mode. The backend build, lint and all 12 focused executor tests passed, including rejection of complain mode, an unconfined process and a different enforcing profile. The live broker canary stopped at profile inspection on this host and confirmed container cleanup. Execution through both stages on an enforcing host remains unverified. The previously staged backend image predates this source change.

## Notebook real-kernel verification — 2026-12-18

The locked runtime image executed two Python cells with shared state and produced the expected stdout value 42. The real-kernel transfer and verifier test also passed. These two tests used a disposable container with a read-only root, dropped capabilities and private temporary storage. The process reported an AppArmor profile in complain mode. The broker canary with AppArmor required failed at runtime input preload and verified exact container cleanup. Its success assertion now requires the expected cell, execution count and stdout content. Enforcing-mode runtime and verifier execution through the broker remains open.

## Candidate-specific ingress acceptance — 2026-12-18

The candidate ingress verifier checks the running backend tag and digest before registering fixtures. On the current cluster it stopped before registration because workflow-utf8-20261211 is still deployed. The identity check accepted the previously tested candidate Pod and rejected a mismatched digest. After rollout, the verifier also requires the original and derived records to occupy private MongoDB quota slots zero and one. Those post-rollout assertions remain unexecuted. [Latest candidate attempt](../output/verification/dataset-candidate-kind-ingress.json).

## Dataset HTTPS baseline — 2026-12-18

The deployed workflow-utf8-20261211 backend accepted a multipart JSON upload through local kind HTTPS and returned the exact original bytes and SHA-256 digest. Its derived download contained the expected cleaned Unicode value. A second owner received 404 and deleting the parent with a child returned 409. Both fixture accounts and their datasets were removed. PVC and Secret identities matched before and after. The staged backend still needs its own post-rollout ingress check. [Baseline report](../output/verification/dataset-kind-ingress-baseline-20261218.json).

## Dataset candidate on Kubernetes — 2026-12-17

The staged backend image passed all three Dataset checks in a disposable kind Pod with loopback MongoDB and per-check memory-backed storage. Authenticated requests verified the owner quota across two API processes, restart recovery, concurrent upload limits, and disk-full handling. The driver-boundary fault check verified downloads after lost acknowledgments. The fixture namespace was removed. Live Deployment, ingress and PVC acceptance remain pending. [Pod evidence](../output/verification/dataset-kind-pod.json).

## Conditional backend restart — 2026-12-17

The rollout now changes the backend image and resumes one replica in a single Kubernetes JSON Patch after migration. It checks the Deployment UID, expected spec generation after drain, zero replicas, container name and previous image. All eleven rollout tests passed, including a simulated spec change after migration. A kind server dry-run accepted a conditional image and replica update against the current spec and rejected the same request with a stale generation. The live Deployment remained at generation 29 with one ready replica on workflow-utf8-20261211. The maintenance window and live acceptance are pending.

## Rollout drain preconditions — 2026-12-17

The initial scale-down requires the one replica and Deployment resource version observed at preflight. A server dry-run at the existing replica count accepted the current version and rejected a stale version. Kind reported one ready replica on workflow-utf8-20261211 afterward. All ten rollout tests passed, including the conflict path that exits before backup or migration. The live rollout remains pending the maintenance window.

## Combined Workflow and Dataset rollout preflight — 2026-12-17

The guarded rollout now accepts `--preflight --dataset-recovery` for the staged Dataset backend. Its apply path restores its MongoDB backup into disposable storage and compares Workflow, Workflow run and Dataset collection hashes and index definitions before applying the four index migrations. Nine rollout tests passed. Read-only local kind preflight verified the image manifest, one ready backend, no autoscaler, no active jobs in six checked collections, and zero records in the three migration collections. Live backup, migration, deployment and ingress acceptance are pending the maintenance window. [Preflight report](../output/verification/dataset-recovery-rollout-20261217-preflight.json).

## Dataset quota index migration — 2026-12-17

Read-only inspection found zero Dataset records in local kind and no valid owner quota index. The new migration installed the schema index twice on disposable MongoDB without changing legacy records. It rejected duplicate occupied slots, admitted a separate owner, and refused an index build over conflicting fixture records while preserving them. The existing Workflow rollout targets the previous image and omits this migration. Before starting the Dataset candidate, the combined rollout must drain older writers, verify its backup, and apply and validate the Dataset index. [Migration evidence](../output/verification/dataset-quota-migration.json).

## Backend candidate staged on kind — 2026-12-17

The kind node now has the verified Dataset backend candidate. Both the linux/amd64 manifest and the CRI config digest match the local export. The live backend still runs one ready replica of workflow-utf8-20261211. The image is available for the maintenance window; migration and live acceptance are pending. [Node evidence](../output/verification/dataset-backend-kind-stage.json).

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

## Dataset Lab numeric CSV boundary — 2026-12-16

The compiled backend parsed and analyzed a 4,889,389-byte CSV at both supported dimension limits (10,000 rows and 100 columns). It returned all 190 expected correlations, retained 50 preview rows and rejected separate over-limit row and column fixtures with HTTP error code 413 at the parser boundary. In a disposable container limited to one CPU and 512 MiB, parsing and analysis took 4.277 seconds. Peak process RSS across fixture generation and verification was 125,132 KiB. This measures a single valid numeric CSV on this host. Concurrent HTTP uploads, JSON, filesystem pressure and production sizing remain open. [Measured result](../output/verification/dataset-analysis-bounds.json).

## Workflow rollout preflight — 2026-12-16

The kind node has the new backend image. Its linux/amd64 manifest matches the local build. The current backend had one ready replica, no autoscaler and zero active jobs in the checked collections. All eight rollout script tests passed, including recovery from a failed restore before migration. The rollout now restores its own backup into disposable MongoDB and checks Workflow document hashes and index definitions before changing the live database. If the drill fails before migration begins, the script checks the deployment identity and restores the previous replica. The older rollout archive also passed a separate live restore drill. The maintenance window and live acceptance remain pending. [Preflight evidence](../output/verification/workflow-project-admission-rollout-20261216-preflight.json).

## Project archive and Workflow run admission — 2026-12-16

Two authenticated APIs verified both orderings. Archiving a project after initial validation and before run admission rejected the run, made zero provider calls and left no history. After restoration, an admission that won before a subsequent archive completed once and remained readable. Backend build, lint and all 740 tests passed. The local backend image `workflow-project-admission-20261216` was built. Its rollout and deployment acceptance remain open. [Verification](../output/verification/workflow-definition-races-live.json).

## Workflow definition changes during run admission — 2026-12-16

Two authenticated API processes exercised both orderings of definition deletion and run admission. Deletion winning left no history and made zero provider calls. Admission winning preserved the definition and its history until the terminal run was explicitly removed. A stale edit received a conflict, and a fresh run used the edited revision. Recovery preserved fresh unpublished records and removed aged fixtures. Neither a resumed writer nor a restarted process could recreate a removed run. The verifier removed its disposable resources and checked the Docker volume inventory. [Two-API evidence](../output/verification/workflow-definition-races-live.json).

The backend build, lint and all 740 tests across 91 suites passed. The populated restore retained the private admission version. Local kind still runs one ready replica of `workflow-utf8-20261211`. Project archive coordination and rollout to local kind remain open.

## Workflow coordination and populated restore — 2026-12-12

Two independent API processes connected to one isolated MongoDB instance and a local HTTP provider. Exactly one same-owner request reached the provider. A second owner completed a run independently. Cancellation through the peer kept the owner's active slot occupied until the executor closed its stream and recorded the cancellation. A peer restart preserved a healthy lease. After a suspended executor's lease expired, recovery marked its run interrupted once and admitted a new run. When the old executor resumed, its buffered provider output reached neither the client nor stored history. [Two-API evidence](../output/verification/workflow-two-api-live.json).

A MongoDB dump of three synthetic definitions and three runs restored into a fresh, network-isolated database. Both collection BSON hashes and all 16 index specifications matched. The restored data included two owners, a prior definition revision, ordered history, Unicode output and records predating quota slots. Both quota indexes rejected duplicate slots. The active-owner index enforced exclusion during cancellation and allowed reuse after terminalization. Both disposable containers were removed. [Populated restore evidence](../output/verification/workflow-populated-backup-restore.json).

The current source passed the backend build, lint and all 729 tests across 91 suites. Both owner quota regressions passed, including refusal to install the active-owner index over overlapping legacy runs. The provider fixture passed at exactly 262,144 bytes, on one-byte overflow, and at the 30-second deadline. [Definition quota](../output/verification/workflow-quota-live.json) · [Run quota and migration](../output/verification/workflow-run-quota-live.json) · [Provider limits](../output/verification/workflow-provider-limits-live.json).

Kind still runs one replica of `workflow-utf8-20261211`. Next, coordinate definition deletion with run admission across API processes and verify both orderings. Project archive coordination and live rollout of the new active-owner index and writer remain open. [Workflow lifecycle and rollout](WORKFLOWS.md).

## Workflow quota boundaries, project execution and restore — 2026-12-11

From 99 saved definitions, three concurrent HTTPS requests filled the last slot and returned two quota conflicts. At 499 seeded terminal runs, a local Phi3 run completed and brought history to 500. Two further attempts each received a single SSE quota error. Deleting one terminal run allowed a replacement to complete. Ten pages of 50 summaries returned the exact 500 expected IDs without duplicates. Page 11 returned HTTP 400. [Quota boundary evidence](../output/verification/workflow-quota-boundaries-kind-live.json).

A project owner streamed Phi3 output, retrieved the same result from history, archived the project during a second run and cancelled that run. A second owner could neither read nor cancel it. Archive guards rejected edits, new execution and deletion. The verifier restored and deleted the fixture project. Both acceptance runs removed their test accounts and preserved PVC and Secret identities. The successful execution used a loaded model after an earlier attempt exceeded the deployed 30-second deadline. [Project evidence](../output/verification/workflow-project-kind-live.json).

The pre-migration MongoDB archive restored into an isolated, disposable container. All 16 collections validated, and both Workflow collections matched the recorded hashes and their original 5 definition and 8 run indexes. The archive contained zero documents, so populated-data recovery remains open. [Restore evidence](../output/verification/workflow-backup-restore-20261211.json).

The current backend source also passed the 30-second deadline and 256 KiB output checks against an isolated HTTP provider fixture and real MongoDB. The NDJSON parser now preserves UTF-8 characters split across network reads. At exactly 262,144 bytes the stream matched stored output. One extra byte produced `WORKFLOW_OUTPUT_LIMIT`. The timeout retained the partial output, both failures closed the upstream connection, and the next run succeeded. The backend builds with the pinned Mongoose 9.13.4 dependency after correcting record ID, query and schema types. Backend lint and all 717 tests across 90 suites passed. The local kind rollout replaced the Mongoose 8.24.7 backend with `workflow-utf8-20261211` running 9.13.4. The runtime image matched the built manifest. All 16 collection counts, both Workflow index inventories and seven PVC/Secret identities matched before and after rollout. Both HTTPS acceptance runs passed again on the new image. The production dependency audit returned three moderate findings and zero high or critical findings. [Rollout evidence](../output/verification/workflow-utf8-kind-rollout.json). [Runtime limits](../output/verification/workflow-provider-limits-live.json).

## Workflow quotas deployed to local kind — 2026-12-11

The local kind backend now runs `workflow-quota-20261211` with both unique owner/slot indexes. The rollout drained the old writer, backed up MongoDB and created the indexes. Its final image check failed because Kubernetes reported the OCI index digest. A read-only postcheck traced that index to the built amd64 manifest and config, confirmed the backend was Ready, and verified the indexes and the identities of the Deployment, PVCs and Secrets. Both Workflow collections contained zero records before and after migration. The backup passed checksum and decompression checks. The subsequent restore drill is recorded above. [Rollout](../output/verification/workflow-quota-rollout-20261211.json) · [Postcheck](../output/verification/workflow-quota-rollout-postcheck-20261211.json).

Through the deployed HTTPS API, a user created, listed and read a definition. MongoDB assigned slot 0, which the API omitted from its responses. A second user received 404 on read and delete. Owner deletion released the slot, and the verifier removed both test accounts. The production backend dependency audit reported three moderate findings and zero high or critical findings. [Authenticated API result](../output/verification/workflow-quota-kind-live-20261211.json).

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

The scope is the remaining master-platform roadmap, completed in verified slices. `ROADMAP.md` and `STATUS.md` are the canonical feature-state records. Obsidian links this plan and records checkpoints; it is not a second code workspace.

## Completed slice: local-kind repository importer isolation

- [x] Separate non-root importer pod with no application secrets, datastore mounts, API token, or permitted network traffic.
- [x] Fixed Unix socket shared only with the backend through a narrow node-local directory; backend mount read-only; no process fallback.
- [x] Explicit local-kind node placement, guarded directory provisioning, resource limits, and startup/health/recovery behavior.
- [x] NetworkPolicy contracts exclude the importer from namespace-wide DNS permission.
- [x] Kustomize and GitOps ownership remain complete; test and deployment scripts include the importer.
- [x] Live valid/hostile import, unavailable/recovery, importer child observation, service-network denial, restart persistence, and exact user/report cleanup acceptance; terminated Pod API record retention remains a host limitation.
- [x] Record evidence and limits before upgrading feature status.

## Ordered implementation queue

Current deployment state (2026-12-01): current-source backend/importer and frontend images are deployed; all seven core pods are Ready. Guarded importer boot provisioning and bridge recovery passed local acceptance. Trusted local HTTPS now passes real Chrome login, metadata-history pagination and responsive viewport checks. A declarative TLS overlay matches the live configuration and setup refuses accidental HTTP downgrade. [Latest browser evidence](../output/verification/kind-frontend-live.json). RAG embedding configuration and durable worker rollout now pass live HTTPS indexing/retrieval, owner isolation and backend-restart acceptance; the browser upload/index/query/citation/delete journey also passes after fixing mobile content-scroller overflow. Unattended bridge host-reboot recovery, Notebook isolation and remote infrastructure/provider gates remain open.

1. Local-kind importer slice completed; portable/multi-node isolation, broader archive fuzz/soak/sizing remain. Bounded cross-field response consistency and explicit-directory compatibility now pass local native-process/socket acceptance; current-source images passed live concurrency, isolation, outage/recovery and restart acceptance.
2. Notebook dependency/image locking is implemented and verified at source/build level. Required AppArmor-host execution remains blocked by Docker exec profile application; fencing and worker/browser coverage remain.
3. Benchmark native host/GPU, browser comparison/export, second-user, restart/in-flight recovery, and live provider-fixture limits are verified. Local production lease/executor expiry, checkpoint takeover, stale-fence rejection, and HTTP-stream abort now pass real-datastore acceptance. Separate production workers also pass same-host checkpoint SIGKILL recovery and SIGSTOP/stale-resume rejection through the default queue/reconciler. External-provider, container GPU/bridge, cross-host partition/timing/failover and Redis rollback/restore acceptance, and distributed project coordination remain. The 100-run retention quota now passes eight-process admission and authenticated API/restart acceptance; the local-kind rollout drained legacy writers and installed the enforcing index; broader rollout still requires that gate.
4. RAG cursor pagination and opt-in native background crash recovery are locally verified. The atomic owner quota and transient retries are locally verified. Opt-in stale-vector/late-write cleanup and source-backed collection enrollment now pass local acceptance. Legacy unleased-record reconciliation now has an explicit stopped-writer migration verified against isolated MongoDB; existing data has not been migrated. Continue historical orphan-only collection reconciliation, distributed project coordination, and document/repository adapters; see [cleanup rollout](RAG_VECTOR_CLEANUP.md).
5. Workflow vertical slices with explicit validation and execution contracts.
6. Remaining phase requirements below, including distributed coordination, atomic quotas, retention, Dataset resource bounds, and shared GPU scheduling.

## Full phase inventory

- [x] Phase 0 — Audit: completed 2026-08-23.

- [ ] Phase 1 — Repository stabilization: code/configuration slice completed; local Compose health and Notebook restart persistence are verified, while the broader Phase 1 E2E matrix remains pending.

- [ ] Phase 2 — Runtime/provider configuration: provider-neutral adapters, validated topology, and Settings connection APIs/UI are implemented and locally tested; live Settings/provider switching and external-provider E2E remain pending.

- [ ] Phase 3 — Core AI: model catalog/management, GPU probing, and smart routing are implemented and locally tested; host Ollama/GPU E2E remains pending.

- [ ] Phase 4 — Project Rooms: the owner-scoped core lifecycle, activity, deletion safeguards, project-document archive boundary, restart persistence, and second-user isolation passed production-Compose browser/MongoDB verification. State remains Experimental while export/import, cross-resource orphan/cascade policy, and the complete associated-feature matrix remain incomplete.

- [ ] Phase 5 — Code Lab: the supported Python/JavaScript critical path is Complete after real browser run/cancel traversed Redis, the worker, disposable Docker execution, MongoDB history, and restart persistence. Additional requested languages and immutable runtime-image digests remain follow-up scope and are not part of that completion claim.

- [ ] Phase 6 — Document Studio: six browser-local structural PDF utilities are Implemented with documented limits. Isolated PDF text extraction plus bounded English PNG/JPEG/scanned-PDF OCR passed production API/browser/restart paths. Overall Document Studio remains Experimental because conversion, previews, searchable PDFs, queues/batch processing, and the remaining utilities are planned.

- [ ] Phase 7 — Document AI and RAG: bounded TXT/Markdown plus completed stored PDF/OCR Knowledge/RAG paths passed real Ollama/Chroma/Mongo/browser verification with conservative page references and restart persistence. Cursor pagination and opt-in durable indexing now also pass local real-provider/vector-store/browser acceptance, including API crash recovery, stale-generation retrieval exclusion, and datastore restart. The 200-source owner quota and bounded transient retry/restart paths are locally verified. Opt-in automatic stale-vector/late-write cleanup and source-backed collection enrollment also pass native local acceptance. State remains Experimental; historical orphan reconciliation, distributed project coordination, DOCX/repository ingestion, reranking, searchable PDFs, structured document intelligence, and broader document AI remain pending.

- [ ] Phase 8 — Repository Intelligence: the deterministic, read-only ZIP analyzer passed production-Compose browser upload/export, scope/archive guards, second-user rejection, traversal rejection, Mongo restart persistence, deleted-project report recovery/deletion, deterministic 100-report pagination, bounded fail-closed classic-ZIP end-record discovery, child-process availability isolation, and dedicated non-root/network-disabled local/production Compose importer isolation. A selected target-host acceptance now also passes two concurrent near-limit imports, fixed busy admission, entry-count/compression-ratio/manifest-count hostile rejections, zero swap, cgroup sampling, recovery, cleanup, and volume preservation. A separate local-kind importer pod now also passes real uploads, service-network denial, outage/recovery, backend restart persistence, and exact cleanup with preserved resource identities. State remains Experimental while broader fuzz/soak/production sizing, portable/multi-node importer isolation, and distributed leases/quotas remain pending; GitHub/local-directory adapters, repository RAG, and deeper AI/security analysis remain planned.

- [ ] Phase 9 — Agent Runtime: the local single-replica critical path is Implemented after real production-browser Ollama success/cancel, Mongo history/deletion, and backend-restart persistence passed. Overall Agents remain Experimental: tools and approvals are not implemented, and execution coordination/retention enforcement remain process-local without distributed, remote, or Kubernetes acceptance.

- [ ] Phase 10 — **Experimental Workflows**. Real browser tests cover the fixed `Input -> Prompt -> LLM -> Output` graph, including Ollama completion and cancellation, saved history, deletion, and backend restart. Atomic owner quotas for 100 definitions and 500 runs passed isolated multi-process MongoDB and authenticated API checks. Local kind HTTPS checks reached both quota limits, verified slot reuse, streamed and stored a project run with Phi3, and exercised owner-only cancellation after archive. Two isolated API processes sharing MongoDB passed owner admission, peer cancellation, lease expiry and stale-executor recovery. The local kind backend still runs the earlier single-replica image. Cross-process coordination of project changes, additional node types and remote provider acceptance remain open.

- [ ] Phase 11 — AI Engineering Lab: Dataset Lab's core browser/auth/MongoDB/filesystem lifecycle, restart persistence, archive behavior, scope separation, and second-user isolation passed live; hostile-resource tests and several requested analysis/ML features remain. Fixed-suite Model Benchmarks now also pass native host-Ollama/NVIDIA observation, compatible-run browser comparison/export, second-user isolation, queued and in-flight crash recovery, and complete datastore/API/worker restart persistence. Separate live provider-fixture checks pass the real 180-second timeout, UTF-8 output boundary, two-worker serialization, 100-record retention, and concurrent owner admission. Local real-datastore lease/executor expiry, checkpoint takeover, stale-fence rejection, and HTTP-stream abort now pass controlled acceptance. Separate production workers also pass same-host checkpoint SIGKILL recovery and SIGSTOP/stale-resume rejection through the default queue/reconciler. Container GPU/bridge, external-provider, cross-host partition/timing/failover and Redis rollback/restore acceptance, and distributed project coordination remain. The 100-run retention quota now passes eight-process admission and authenticated API/restart acceptance; the local-kind rollout drained legacy writers and installed the enforcing index; broader rollout still requires that gate. Notebook Mode has authenticated editing, durable Mongo/BullMQ runs, a portless opt-in broker, disposable Python execution, removal-before-independent-verification, cancellation, history, worker health/lease controls, and locally executed restart persistence. The selected Notebook Python graph now has a 52-package wheel-hash lock, and execution uses immutable image IDs; both images pass all 68 image tests. The required AppArmor canary still fails at a host Docker exec profile transition. The phase remains Experimental pending functioning AppArmor-host acceptance, horizontal fencing, remote/Kubernetes proof, and broader worker/browser coverage. ML experiments/training, Python/AI dataset transformations, and a general shared GPU queue remain Planned.

- [ ] Phase 12 — Infrastructure: **Experimental**. A bounded local kind core now deploys frontend, backend, MongoDB, Redis, ChromaDB, and Traefik with private data services, persistent claims, probes/resource/security controls, default-deny NetworkPolicies, and a hardened Unix-socket bridge to loopback-only host Ollama. Live ingress/auth/Socket.IO/Phi3 streaming, bridge restart, Mongo/backend restart persistence, and a declared allowed/denied network graph passed. The phase is not complete: worker services, GPU proof, TLS, portable storage/backup, multi-node/remote CNI acceptance, and browser acceptance with local DNS remain.

- [ ] Phase 13 — Experimental observability and GitOps slices. Opt-in local-kind Prometheus/Grafana passed backend scrape, browser dashboard, restart persistence, backend-process MongoDB/Redis availability, independent fixed-target MongoDB/Redis/ChromaDB reachability, explicit CPU-only GPU-unavailable telemetry, and backend/subsystem alert firing/recovery lifecycles with browser-visible state. Private Alertmanager passed outage recovery plus authenticated, fingerprint-correlated firing/resolved delivery to a transient in-cluster receiver while the committed baseline remains null-routed. Tokenless Fluent Bit plus private Loki passed tag-derived structured search, Loki/PVC restart persistence, sink-outage recovery, collector restart, and a real browser logs panel under default-deny policy. A separately opt-in secret-backed Datadog overlay passed one correlated authenticated gzip `/api/v2/logs` delivery plus dual-Loki search against a private in-cluster receiver; real Datadog SaaS acceptance remains unverified. Separate Argo CD infrastructure/application Applications passed ordered exact-commit sync, self-heal, bounded pruning, controller restart, core acceptance, and PVC/Secret preservation. Deep datastore/queue metrics and performance, provider/worker reachability, real GPU/DCGM acceptance, production-durable remote log storage/backup, operational paging/escalation, remote Git/cluster proof, and production GitOps hardening remain Planned.

- [ ] Phase 14 — **Experimental foundation**. Standalone production Compose provides a loopback-only inner edge, private application/data networks, separate provider egress, stable volumes, resource/security bounds, strict mode-0600 configuration preflight, authenticated remote-provider configuration, digest-only image references, and offline same-datastore-image application recovery into fresh volumes. Local drills passed provider streaming, recreation persistence, recovery of Mongo identity/dataset bytes/Redis state/raw Chroma content, and a same-host Hybrid provider outage/recovery contract. A separate operator-managed Nginx cell passed strict private-CA/hostname TLS, fixed-origin routing, forwarding-spoof resistance, authenticated SSE, restart persistence, and exact cleanup. Public DNS/trust and certificate lifecycle, real registry artifacts, a clean remote host/provider, authenticated/encrypted off-host retention, cross-host migration, remote monitoring, and laptop-independence remain Planned.

- [ ] Phase 15 — **Experimental**. Default-deny local-kind NetworkPolicies and production-Compose recovery passed. Bounded security work now enforces bcrypt byte limits, a ten-session cap, Mongo compare-and-swap rotation, and Implemented local browser refresh, natural access-expiry/recovery, hash-exact cleanup of correctly presented expired refresh sessions, exact presented-predecessor revocation during browser login/registration replacement, plus two-tab Chromium/Web Locks coordination. The auth paths use an HttpOnly/Secure/Strict `__Host-` cookie, exact-Origin/token-bound CSRF, explicit access/refresh token types and distinct signing keys, bounded canonical lifetimes, an origin-wide mutation lock, monotonic state, per-login lineage against cross-session replay, hash-absent stale-replay safety, restart recovery, and logout refresh revocation. Production dependency audit highs fell from two to zero; authenticated-read performance and Hybrid provider outage/recovery cells also passed. These remain local proofs, not tenant isolation, complete identity/account lifecycle, early access-token revocation, background expired-session sweeping, no-Web-Locks/broader-browser or crash-transparent behavior, transactional cross-account replacement, all-session/token-family revocation, sustained/mixed or multi-user sizing, remote CNI/DR, Kubernetes recovery, or production certification. Broader security/performance review and the real remote-host acceptance cell remain incomplete.

## Acceptance and external dependencies

Completion requires behavior, focused regression, build/lint as applicable, and the specific live acceptance named by the phase. Mock or same-host acceptance does not substitute for a real remote host/provider, public DNS/TLS, SaaS tenant, or functioning kernel isolation. Discover available local resources first; request only missing user-controlled resources when dependent work is ready. Do not delete or recreate existing persistent data volumes. Keep unsupported features accurately classified.

## Checkpoints

- 2026-11-20: Closed the Compose importer resource checkpoint. Full builds/lint, three importer/production contract files, Compose rendering, and diff checks passed. Production audit: zero high/critical and six moderate dependency findings. Prior full regression: backend 579 tests, frontend 162 tests. Live evidence: [resource acceptance](../output/verification/repository-importer-resources-live.md).
- 2026-11-20: Kubernetes work started. No active kube context or kind node was found; only the Compose importer is running. Existing Compose containers are stopped and their volumes retained. No startup or data mutation performed by this planning step.

- 2026-11-20: Local-kind importer acceptance passed; see [evidence](../output/verification/repository-importer-kubernetes-live.md). Notebook transitive dependency hashing and immutable image selection followed this slice. Four focused importer contracts, Kubernetes/observability regressions, GitOps contracts, and syntax checks pass.

- 2026-11-20: Notebook locking source/build slice passed: 52 unchanged package versions with wheel hashes, both images built, 68 image tests, backend 83 suites/583 tests, build/lint, lock/tooling/Compose checks, and hash tamper rejection. Required AppArmor canary fails at the host Docker exec profile transition; exact container cleanup passes. See [evidence](../output/verification/notebook-locking.md). No host isolation was disabled.

- 2026-11-21: Benchmark native host/GPU observation, browser comparison/export, ownership, restart and in-flight crash recovery, plus separate live provider-fixture bounds/concurrency/retention acceptance pass. Mobile comparison-selector overflow was reproduced and fixed. Builds/lint, 40 backend and six frontend Benchmark tests, tooling/syntax checks pass. [Evidence](../output/verification/benchmark-host-live.md). External-provider and broader distributed/container acceptance remain pending.

## Active next work

Local kind HTTPS quota boundaries, project execution and archived-project cancellation passed. All ten history pages passed in local kind. The isolated compiled backend passed provider deadline and output-byte checks. The current backend is deployed and verified in local kind. The next Workflow implementation slice is owner-scoped execution coordination and cancellation across backend replicas. The current execution lease and abort controller live in one process. The local HTTPS browser, durable RAG and Benchmark worker checkpoints below cover earlier deployment work. Notebook host isolation and remote cluster/provider acceptance remain open.

### RAG implementation in progress — 2026-11-21

Added opt-in `GET /knowledge/sources?cursor=` pagination with 50-record pages, a bounded lookahead, owner/project/recovery filtering, descending immutable ObjectId traversal, and an owner/project/ObjectId index. The legacy response remains during UI migration. Service/route regression covers continuation, lookahead exclusion, malformed cursors, and routing. This is not a completed RAG slice: frontend pagination, live multi-page/isolation acceptance, quotas, and durable indexing/recovery remain required.

The Knowledge UI now requests cursor pages, exposes Previous/Next controls, invalidates stale requests during page changes, rejects malformed/duplicate/out-of-order pages, and determines query availability from scope-wide status rather than the visible page. Frontend build/lint and 16 Knowledge contract tests pass. Live database/browser multi-page acceptance and durable indexing are still pending.

Live Knowledge API/MongoDB pagination acceptance now passes 388 seeded records: 217 workspace, 103 project, 57 orphaned, and 11 second-user records. Exact traversal, tied timestamps, owner isolation, malformed/mixed cursor rejection, deleted-cursor continuation, concurrent new insertion, restart persistence, and exact fixture cleanup pass. No inference was invoked; existing volume identities were preserved. Evidence: [result](../output/verification/knowledge-pagination-live.json). Browser navigation, quotas, and durable indexing remain pending.

Knowledge browser pagination acceptance now also passes real login, all five workspace pages, project/recovery switching, Previous/Next controls, and returning to workspace with no mixed records or page runtime exceptions. Evidence: [live report](../output/verification/knowledge-pagination-live.json). Cursor pagination is verified for the selected native API/MongoDB/browser topology. Durable background indexing/recovery and quotas remain the next implementation work.

Durable indexing preparation: new ingestions persist a private input snapshot capped at 65,536 UTF-8 bytes, excluded by default and never serialized publicly. Ready publication atomically removes it; failed records retain it for future retry. Index execution is separated from source creation. Existing indexing remains synchronous until worker ownership, dispatch/reconciliation, and restart/fencing acceptance are implemented. Backend build/lint and focused snapshot/privacy/bounds regression pass.

The indexing lease primitive now passes real MongoDB eight-way claim contention, server-time expiry, rejection of expired renewal and stale publication filters, and three-attempt exhaustion using a one-second test lease. Default lease duration is 30 seconds. Queued sources are protected from deletion. Evidence: [lease result](../output/verification/rag-indexing-lease-live.json). This primitive is not yet wired into ingestion/publication or vector writes: dispatch stays disabled until generation-specific vector fencing, worker lifecycle, recovery, and retry exhaustion handling are integrated.

### RAG worker checkpoint — 2026-11-21

Opt-in `RAG_BACKGROUND_INDEXING_ENABLED=true` now persists queued ingestion and runs a bounded Mongo-backed polling worker inside the API process. Server-time claims, heartbeat renewal, generation-specific vector IDs, fenced publication, bounded exhausted-attempt terminalization, and shutdown draining are integrated. Default remains synchronous. Existing unclaimed synchronous records are not taken over.

Backend build/lint and 91 focused tests pass; frontend build passes. Isolated real-Mongo acceptance with synthetic embedding/vector adapters passes two-worker claim contention, abandoned-claim discovery, expired-worker publication rejection, replacement-vector preservation, snapshot removal, and attempt exhaustion. The live test caught and fixed a private-field candidate projection bug. [Evidence](../output/verification/rag-worker-live.json).

This does not complete durable RAG acceptance. Real Ollama/Chroma crash/restart/browser acceptance, stale-generation vector garbage collection/retrieval saturation, atomic source quotas, and distributed project coordination remain. Provider errors currently terminalize rather than retry; expired abandoned claims retry at most three times. Source fixtures were deleted exactly. Docker initially reported a zombie-process removal failure; after the container exited, retry removed its exact container record successfully. No existing application volumes were modified.

### RAG real recovery acceptance — 2026-11-21

The opt-in background worker now passes production native-API acceptance with real host Ollama (`all-minilm:22m` embeddings and `phi3:latest` generation), isolated MongoDB/Redis/Chroma, and real Chrome. A response-delay proxy allows a real Chroma upsert to finish, then SIGKILL interrupts the API before publication. Restart waits for the natural 30-second lease expiry, claims attempt 2, and publishes only its generation. Private retry content is removed on publication. Chrome upload displays queued/indexing with deletion disabled, auto-refreshes to ready, and retains ready state after reload. All three datastores and the API restart with the source and vectors intact. Cross-owner read/delete rejection and owner deletion of both current/abandoned vectors pass.

Retrieval now constrains Chroma ranking to the published generation of each ready source, preventing stale vectors from consuming its result window. Live acceptance seeds 100 obsolete vectors and still retrieves the valid source for a real Phi3 answer. A separately reproduced startup bug is fixed: valid AI timeouts longer than 120 seconds no longer violate the Chroma client's maximum; its timeout is capped independently.

Evidence: [live report](../output/verification/rag-recovery-live.json) and [browser screenshot](../output/verification/rag-recovery-browser.png). Exact test accounts, vectors, temporary containers, and network were removed; existing volume identities were preserved. Non-root Chroma uses stdout logging in the verifier. Backend build/lint, all 84 backend suites / 601 tests, and 16 frontend Knowledge tests pass.

This is a native local topology, not remote/Kubernetes or distributed project acceptance. Background indexing stays opt-in. Automatic stale-vector garbage collection (including late writes during deletion), atomic source quotas, legacy synchronous-orphan reconciliation, provider retry policy, and broader worker scheduling remain pending. Full master-platform completion remains active.

## Atomic Knowledge source quota — 2026-11-21

Admission now stores a private integer slot on the same source document. A unique partial `{ ownerId, quotaSlot }` index bounds new sources to 200 per owner across all statuses and scopes. Concurrent slot conflicts retry only another free slot; document deduplication and ambiguous database failures do not silently consume extra capacity. Deletion releases capacity atomically with source removal. Missing or incompatible enforcing indexes fail closed.

Legacy sources are preserved and reserve capacity without rewriting their data. Owners already over 200 keep their records and cannot add another. Before rollout, drain every old API writer: legacy writes without slots must not continue concurrently with the new admission algorithm. The additive migration does not delete or rewrite source data. With the target `MONGODB_URL` supplied through the approved environment, inspect using `node scripts/migrations/20261121-rag-quota-index.cjs`; add `--apply` to create the enforcing index, then inspect again before starting updated writers. This migration has been verified only in the isolated acceptance database, not applied to existing application data here.

[Live quota evidence](../output/verification/rag-quota-live.json) proves eight-process contention, 196 preserved legacy records plus exactly four admitted sources, rejection beyond 200, an independent owner's separate allowance, deletion/readmission, a writer killed after insertion, duplicate-document behavior, fail-closed missing index, and Mongo restart persistence. Fixture accounts/container/network were removed and existing volume identities preserved. Current backend build/lint and 80 focused RAG/Knowledge tests pass.

The quota bounds source metadata/input count, not Chroma storage left by abandoned attempts. Automatic stale-vector garbage collection and late writes after deletion remain unfinished. Background recovery remains opt-in; remote/Kubernetes and distributed project coordination remain unverified.

## Durable indexing retry and publication safety — 2026-11-22

The background worker retries adapter-classified transient failures at most three total attempts, with Mongo-server-time 5-second and 10-second backoff. Queued status prevents late heartbeats from erasing backoff; stale tokens cannot requeue another worker's attempt. Terminal validation, authorization, cancellation, and unknown errors do not receive automatic retries. The private input snapshot is retained on failure and removed when ready publication succeeds.

Real end-to-end acceptance exposed a Chroma adapter classification gap: HTTP 503 was previously terminal. The adapter now marks 408, 429, 500, 502, 503, and 504 retryable; 400/401/403/404/409/422/501/505 remain terminal. The isolated production API with real host Ollama/Chroma passes a proxy-injected 503, API restart during persisted backoff, and successful second-attempt publication. Three injected 503 responses pass real 5s/10s backoff and terminal exhaustion without a fourth dispatch. Existing crash/generation, browser upload/quota, ownership, datastore restart, exact cleanup, and volume-preservation checks also pass. [Evidence](../output/verification/rag-recovery-live.json).

Publication error cleanup is now fenced: the repository returns whether its failure/requeue transition matched an active owner, and vector deletion occurs only after that confirmed transition. This prevents a lost Mongo ready acknowledgement from deleting already-published vectors. Unit regression covers uncertain publication and unavailable failure acknowledgement. An isolated real-Mongo test commits ready, simulates the lost reply, and verifies that ready metadata, generation, and synthetic vectors remain intact. [Evidence](../output/verification/rag-quota-live.json).

Backend build/lint and all 85 suites / 632 tests pass. The 200-source quota is also verified at the real production API/browser boundary. This is local native acceptance, not remote/Kubernetes or distributed project coordination. Automatic stale-vector cleanup, late writes after deletion, and legacy synchronous-orphan reconciliation remain unfinished; full platform completion is still pending.

## Kind socket recovery and current-boot verification — 2026-11-25

The guarded recovery tool restored the missing ownership marker in the existing empty root-owned Ollama socket directory after checking the exact kind node, read-only bind mount, stopped bridge, and absence of unexpected consumers. The directory inode stayed `58:153`; the cluster was not recreated. Starting the existing bridge restored its health endpoint and backend Unix-socket access to all five installed host Ollama models.

Current runtime evidence supersedes the earlier unavailable-deployment observation: all seven core pods are Ready and ingress `/api/v1/health` returns healthy. The importer boot unit is enabled and active; its installed script matches the repository SHA-256. Current-boot journal evidence shows socket provisioning completed at 07:46:35 UTC, before kubelet became active at 07:46:36, following node startup at 07:46:29. The tmpfs retains noexec/nosuid/nodev, 1 MiB, directory 10001:10002:770, and socket 10001:10002:660. All five PVC UIDs match the earlier recorded identities.

All 14 socket recovery/lifecycle/manifest tests pass outside the sandbox. This turn repaired the bridge and inspected the already completed node boot; it did not initiate another node restart or verify application-data contents. It does not establish current-source deployment, authenticated inference/import acceptance, host-reboot persistence of the Ollama bridge, Notebook AppArmor recovery, or remote/multi-node acceptance. Those and the remaining platform requirements stay open.

[Live evidence](../output/verification/kind-socket-recovery-20261125.md).

## Recovered kind application acceptance — 2026-11-25

The recovered local kind deployment passes the existing production importer verifier: two concurrent near-limit uploads, three hostile archive rejections, owner isolation, nine datastore network denials with four positive controls, importer outage/recovery, and stored-report persistence after backend restart. Seven exact fixture accounts/reports were removed; PVC/Secret and Compose-volume identities were unchanged.

The strengthened core verifier now selects `kind-kfive` explicitly, bounds kubectl calls, compares the entire saved conversation after MongoDB/backend restart, and guards cleanup by both user ID and generated email. Live frontend/readiness/Socket.IO handshake, authenticated model discovery, real Phi3 streaming, bridge restart, login persistence, and exact conversation preservation all pass. The exact test account and conversation were removed and absence verified.

These checks used backend/importer image `sha256:62f394205b20d97580ad77971506e705e84b5e20316fcc485a0283c2c0412dce`, imported November 20. They establish recovery of that deployment, not acceptance of newer RAG/Benchmark/importer source changes, a host reboot, a full browser workflow, or remote/multi-node behavior. Current-source image deployment with required quota-index rollout remains the next local deployment gate. Notebook AppArmor and external infrastructure/provider requirements remain open.

[Core evidence](../output/verification/kind-core-recovery-20261125.md) · [Importer evidence](../output/verification/kind-importer-recovery-20261125.json).

## Current-source backend rollout — verified November 25, checkpointed November 30

The November 25 backend/importer build was deployed after draining the old API writer and applying both additive quota indexes. RAG source and Benchmark run counts were zero before and after migration. Both workloads reached Ready on the verified imported image index `sha256:cb3ae3d755178e4d63e80fff56d2389734eb51b0ffdd5e857109100df9585776`, containing the built amd64 manifest `sha256:0cdfe1080aeedb478c55e3f1b202752a8fbea2df093ae1f272c4b902cf82469e`. PVC and Secret identities were preserved. The initial manifest-versus-index assertion triggered rollback; the corrected check verifies the exact index-to-manifest mapping before rollout.

Live current-image importer acceptance passed concurrency, hostile rejection, owner/network isolation, outage/recovery, and backend restart persistence with exact fixture cleanup. Core acceptance also completed with exit code 0: authenticated real Phi3 streaming, bridge restart, MongoDB/backend restart, and exact saved-conversation preservation. Core fixture `6b06d58e4307ba24c7f10132` was deleted with absence checked. Backend production audit reported zero high/critical and two moderate findings. These are November 25 results; November 30 resumption separately confirms all seven core pods Ready.

Frontend remains on the previous image and is being rebuilt. Opt-in background RAG/cleanup, Benchmark worker deployment, browser acceptance of the updated application, Notebook host isolation, and remote infrastructure/provider gates remain open. The full platform goal is not complete.

[Rollout evidence](../output/verification/kind-current-source-rollout-20261125.json) · [Importer evidence](../output/verification/kind-current-source-importer-20261125.json).

## Frontend rollout and secure-origin browser gate — 2026-11-30

Built and deployed `kfive-ai-frontend:acceptance-20261130`. The imported index `sha256:5130490ee76fd205ed832e0c73c6651e56cbcd8ca3000be6242f81a16f8a509c` contains exactly the built amd64 manifest `sha256:50d880a7b4b8b39b37fa1e0ce8e7c18bedd91d43394a35fed031464a47f73002`; frontend rollout is Ready. Build/lint and all 23 frontend files / 164 tests pass. Production dependency audit has zero high/critical and four moderate findings (the full build-time dependency graph has additional advisories).

New real-Chrome acceptance uses the actual ingress, real login, and an exact disposable account with 51 metadata-only sources to exercise cursor navigation at 1440/768/375. It fails before navigation: `http://kfive.local:8088` is an insecure context, with `crypto.randomUUID` and Web Locks unavailable. Login displays “Secure browser session identity is unavailable.” Redacted screenshot inspection confirms the error. Both runs removed the exact account and 51 records and verified absence; no vectors were created. No auth guard or browser security setting was weakened.

Verdict for authenticated browser use on this origin: DO NOT SHIP. Pagination/responsive interaction checks have not run past login, visual baseline is inconclusive, and accessibility was not audited. Next: provide a trusted HTTPS path for the local kind application with matching public origin/CORS, then rerun `scripts/verify-kind-frontend-live.cjs`. Frontend deployment is not browser acceptance. RAG/Benchmark worker, Notebook isolation, remote-provider/cluster and other master-platform gates remain open.

[Browser evidence](../output/verification/kind-frontend-live.json) · [Redacted screenshot](../output/verification/kind-frontend-failure.png).

## Compatible dependency security fixes — 2026-12-01

Updated compatible dependency resolutions, including shell-quote 1.12.0, cross-spawn 7.1.2, Engine.IO 6.6.13 and Handlebars 4.7.10. A narrowly scoped TypeScript ESLint parser override resolves minimatch 9.0.9. The shell-quote regression demonstrates the previous comment/newline serialization defect without executing unsafe shell input and passes with the update.

Verification: backend 86 suites / 681 tests, frontend 23 files / 164 tests, code-runner 30 tests, tooling security 4 tests, all workspace lint and all three builds pass. Tooling/TLS/Kubernetes combined checks passed 15 tests; npm dependency resolution and whitespace checks pass.

Final npm audit: full graph 25 advisories (2 critical, 1 high, 20 moderate, 2 low); production-only graph 6 moderate, zero high/critical. Remaining high/critical entries are tinypool, Vitest and Vite. Initial full graph was 32 (4 critical, 11 high, 15 moderate, 2 low); advisory metadata changed during the work, so this is a snapshot comparison, not a fixed-dataset reduction measurement. Both audits intentionally exit nonzero while advisories remain.

These are local dependency graph results, not deployed-image scans. Existing running images have not been rebuilt or rolled out with these dependency updates. The Vite/Vitest upgrade, remaining moderate advisories and patched-image rollout remain open; the master-platform goal remains active.

[Evidence](../output/verification/dependency-security-20261201.md)

## Vite/Vitest toolchain security migration — 2026-12-01

Upgraded frontend tooling to Vite 8.4.0, Vitest/coverage-v8 5.1.2, React plugin 6.3.0 and PWA plugin 2.0.0. Removed the obsolete Vite 5 peer resolution through dependency deduplication. Declared the supported Node range (22.12+ on 22.x, 24.x, or 26+) in root/frontend manifests and README. Made Node types explicit for the existing source tests and migrated the rejected object-form chunk configuration to a Rolldown chunk function.

Final full npm audit reports 18 advisories: 16 moderate, 2 low, zero high and zero critical. This supersedes the earlier full-graph security snapshot, not its production-only snapshot. Remaining advisories still require review; this is not a clean audit or a deployed-image scan.

Verification after deduplication: frontend 23 files / 164 tests, backend 86 suites / 681 tests, code-runner 30 tests, tooling regression command, all workspace lint and all three builds pass. PDF coverage on the upgraded runner also passes its existing 80% thresholds (88.26% lines, 86.81% statements, 83.43% branches, 100% functions). Production build generates 43 PWA precache entries. Backend fixtures required approved local socket access after sandbox EPERM failures; the authorized rerun passed. The build retains a nonfatal warning about future native-config support for __dirname.

No new image rollout or browser acceptance has been performed for this toolchain. Next: verify the generated application in Chrome, rebuild/roll out patched images with preserved resource identities, and continue the remaining platform roadmap. The goal remains active.

References: [Vite migration](https://vite.dev/guide/migration), [Vitest migration](https://vitest.dev/guide/migration/).

[Evidence](../output/verification/toolchain-security-20261201.md)

## Patched images deployed and browser accepted — recorded 2026-12-08

The December 1 rollout and browser reports were inspected on December 8 and both report PASS. Frontend, backend and repository importer were deployed as `security-20261201`; the running backend confirmed Engine.IO 6.6.13 on Node 22.23.2. The frontend manifest is `sha256:dc252a87cc8a1885fd13218f47aaee7622078ba9595e6f643bd5ec60fb03e46d`; backend/importer manifest is `sha256:f9b655904a9e041430ef70c08a8b79ee21e25b1dbe59f76b97de54b66d8d5d64`.

An initial digest-format mismatch triggered a successful frontend rollback. The corrected verifier proves the imported manifest-to-config mapping and checks the exact deployment image and reported runtime identity. The final rollout passed readiness and preserved all PVC/Secret identities. Chrome then passed HTTPS login, empty-upload rejection, real embedding ingestion, Phi3 answer/citation, owner isolation, 1440/768/375 viewport bounds, backend-restart persistence and UI deletion with no page runtime errors. Exact fixture accounts, sources, vectors and empty owned collections were cleaned up.

All seven core pods are Ready at the December 8 inspection; that is a current readiness observation, not a repeated full browser run. The browser pass is dated December 1. Visual baseline remains inconclusive, accessibility is unaudited, and service workers were blocked in that browser run. Image OS vulnerability scanning and importer acceptance on the patched image remain open. The host socket bridge required ownership-checked recovery after reboot; unattended recovery remains incomplete. The full platform roadmap remains active.

## Patched importer HTTPS acceptance — 2026-12-08

The repository importer verifier now supports strict HTTPS via `KFIVE_KIND_TLS_CERT_FILE`, with explicit CA, hostname/SNI verification and no insecure fallback. The base HTTP overlay remains supported when no certificate is supplied; the TLS invocation is documented in `docs/KUBERNETES.md`.

Live acceptance passed on `kfive-ai-backend:security-20261201`: runtime process/socket boundary, positive-control backend reachability and importer network denial, two concurrent near-limit ZIP imports with worker sampling, three hostile archive rejections without persisted reports, second-owner isolation, importer outage/read-only access/recovery, and backend-restart persistence. Seven exact fixture identities and their reports were removed. Kubernetes PVC/Secret and existing Compose volume identities are unchanged. Syntax and whitespace checks pass.

This closes patched-image importer acceptance for this local kind deployment. Portable/multi-node isolation, broader fuzz/soak/sizing, distributed coordination and the rest of the master roadmap remain incomplete.

## Guarded Ollama bridge timer recovery — 2026-12-08

Added an ownership-checked bridge reconciler, guarded installer, and opt-in systemd user timer. The reconciler repaired the observed post-reboot root-owned empty socket directory, preserving node, bridge and inode identities. The installed timer leaves a healthy bridge running and automatically restored a deliberately stopped owned bridge in the final 44-second acceptance drill. Socket health, unchanged inode and unchanged Kubernetes PVC/Secret identities were verified.

Socket lifecycle/recovery/reconciler tests, syntax checks, systemd unit validation and whitespace checks pass. The first live probe raced socket startup; the bounded readiness wait was corrected and the repeated drill passed. Maintenance and disable instructions are in `docs/KUBERNETES.md`.

User lingering remains disabled: recovery is active while the user service manager runs, including after login. Pre-login recovery and full host-reboot acceptance are not proven. This does not establish model inference, remote/multi-node recovery or completion of the remaining platform roadmap.

## Benchmark worker failure exit semantics — 2026-12-08

Fixed the benchmark worker entry point so database/queue startup failures, uncaught exceptions and unhandled rejections exit with status 1 after cleanup. SIGTERM/SIGINT remain clean exits when cleanup succeeds. A fatal error arriving during an already-started graceful shutdown now preserves failure status instead of being ignored; cleanup failure also exits 1.

Regression evidence: before the fix, three failure cases incorrectly returned 0 while both normal shutdown cases passed. After the fix, both worker suites pass (12 tests), including cleanup failure and fatal-during-shutdown cases. Backend build, lint and whitespace checks pass. Tests isolate process listeners and mock datastores; they do not establish live crash recovery.

This is source-level work preparing a separate Kubernetes benchmark-worker deployment. The new entry point has not been rebuilt into the deployed image. Worker deployment/readiness, live container/provider execution, cross-host failover and the remaining master-platform requirements are still open.

## Kubernetes benchmark worker execution and isolation — 2026-12-09

Added the opt-in `k8s/local-benchmark` overlay and deployed a separate benchmark worker with pod-local readiness. It receives only MongoDB/Redis credential keys, no API signing secrets, no Service/HTTP port, no application PVCs or importer socket, and a read-only Ollama socket. Explicit policies allow datastore traffic; live positive-control probes verify Mongo/Redis access and Chroma/API denial. The corrected API positive control uses the permitted frontend path, since backend-to-backend Service traffic is denied by the existing policy.

The worker image `kfive-ai-backend:benchmark-worker-20261208` was built and imported with manifest `sha256:5fcafba9ad947d9bccf1f10cfe36cbf4e1f511705dc6a99d970b542090a8b832` and config `sha256:f1366729b5d77621a0c23d1187cfde2399e285ab9d28d9d1e2d4babf9fef55d3`. The December 8 guarded rollout added only the worker and three policies, verified the runtime digest and preserved PVC/Secret identities. The API/importer images remain on their prior security build.

December 9 authenticated HTTPS acceptance passed all six real Phi3 benchmark calls through the queue worker. A second owner could not list/read/stream/cancel/delete the run. Worker restart regained readiness and preserved the exact completed record. Both fixture accounts and their runs were removed; PVC/Secret identities were unchanged.

Readiness clears prior process evidence before datastore startup, refreshes only after a successful Redis heartbeat with queue/subscriber/Mongo ready, rejects stale/future timestamps and dead processes, and cannot republish after shutdown. All 17 targeted tests and rendered-manifest checks pass; backend build/lint passed before image creation. The failure-exit fix is now deployed in this worker.

This establishes the selected single-node worker execution path, not in-flight crash recovery, GPU measurement, cross-host failover, Redis rollback/restore, distributed project coordination or full platform completion. The setup script does not yet expose a benchmark flag; inherited overlay image defaults must be explicitly selected before applying to an existing pinned deployment.

## Reproducible benchmark setup and preflight guards — 2026-12-09

Added `--with-benchmark` and `npm run kind:up:benchmark`. The flag implies RAG/TLS, selects the benchmark overlay and waits for the worker rollout. Setup refuses to omit an existing benchmark-worker Deployment, refuses bridge replacement while the recovery timer/service is active, and verifies that the local backend image contains the worker and pod-local readiness entry points before Secret/bridge/workload changes.

Four executable shell-preflight tests pass, covering worker omission, RAG/TLS implication and early image validation, active-timer refusal, and unsupported GitOps combinations. Six TLS/manifest contracts pass. The existing TLS guard test now stubs systemctl and the worker lookup so it remains independent of the real host timer. Shell syntax and whitespace checks pass.

This validates setup logic and rendered contracts. The full setup command was not rerun against the live pinned cluster, so no new setup/upgrade acceptance or image migration is claimed. Existing worker execution/isolation acceptance remains recorded separately. Full host reboot, in-flight worker crash, remote failover and the broader platform roadmap remain open.

## Kubernetes benchmark in-flight crash acceptance — 2026-12-09

Extended the HTTPS benchmark verifier with an explicit `--crash` mode. It refuses existing queued/running benchmark work, identifies the exact single Ready worker/container, and injects SIGKILL only after the disposable run emits a call-start event. It immediately reads the owned Mongo record to require an uncertain persisted in-flight call, rather than inferring that the kill occurred at the intended point.

Live acceptance passed from 14:57:49 to 14:59:13 UTC. The post-kill record showed call index 0 in flight, one call-start and zero completed calls. Normal lease/queue reconciliation reached `interrupted` with `BENCHMARK_INTERRUPTED`, without an additional call-start or completed result. The same pod's replacement container regained readiness and its restart count increased. Another worker rollout preserved the exact terminal record. Second-owner isolation passed; both exact fixture accounts and their run were removed. PVC/Secret identities remained unchanged.

Syntax and whitespace checks pass. This closes the selected same-node Kubernetes uncertain-call crash acceptance cell. It does not prove provider-side computation stopped after client death, checkpoint-resume after a completed call, cross-host failover, Redis rollback/restore, GPU measurement or the broader platform roadmap.

## Read-only historical RAG collection inventory — 2026-12-10

Added a bounded inventory command for the historical orphan reconciliation work. Each page reads at most 20 Chroma collection descriptors and checks Mongo source/namespace registry references by ID or name. It reads no documents, embeddings or vector metadata and performs no enrollment, status change or deletion. Unreferenced expected-format collections are review candidates only; references, metadata mismatches, pagination limits and database failures are handled explicitly. Offset scans are not a concurrent snapshot.

Four contract tests pass, covering candidates without cleanup authorization, reference preservation, metadata mismatch, unrelated-name redaction, bounded/duplicate/invalid pages, pagination-cap reporting and database failures. Syntax and whitespace checks pass. Read-only live inspection of the deployed matched datastore pair returned zero collections. That establishes the empty inventory path, not populated historical enrollment or deletion acceptance.

Historical collections still require an explicit verified owner/datastore reconciliation workflow before enrollment can authorize the cleanup worker. This inventory is the discovery stage; the remaining RAG and master-platform roadmap remains active.
