---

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

title: KFive AI completion plan
status: active
updated: 2026-11-25
---

# KFive AI completion plan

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

- [ ] Phase 10 — Experimental Workflows: the local single-replica critical path is Implemented for the server-validated fixed `Input -> Prompt -> LLM -> Output` graph after real production-browser Ollama success/cancel, Mongo history/deletion, and backend-restart persistence passed. Overall state remains Experimental: this is not a general automation engine, and additional nodes, project/archive live acceptance, distributed coordination, remote providers, and Kubernetes remain pending. Execution is one process-local run per owner; atomic 500-run retention now passes source and isolated multi-process Mongo acceptance; authenticated full-quota run-route/deletion/restart acceptance also passes, while rollout remains pending. Atomic 100-definition admission now passes source and isolated multi-process Mongo acceptance, and authenticated API/restart acceptance now passes; coordinated deployment remains pending. Workflow and Agent leases remain separate rather than a shared GPU job queue.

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

The November 25 current-source backend/importer rollout and additive quota-index migration passed local runtime acceptance; the November 30 frontend build is deployed. Real Chrome login on HTTP `kfive.local` is blocked by missing secure-context APIs. Implement trusted local HTTPS with matching public origin/CORS and rerun the deployed browser verifier before claiming updated UI acceptance. Preserve data and auth protections. Continue opt-in RAG/Benchmark worker deployment, Notebook hardened execution, and all remaining phase requirements. Approved external-provider resources and remote-host acceptance remain unavailable; full platform completion remains active.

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
