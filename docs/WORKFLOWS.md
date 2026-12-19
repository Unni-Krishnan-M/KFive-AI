# Workflows

The local fixed-text workflow is **Implemented** on a single backend replica. Workflows overall remain **Experimental**. The general builder, additional nodes, coordination of project changes across replicas, and remote deployment remain open.

```text
Input -> Prompt -> LLM -> Output
```

It is not a general-purpose workflow builder, automation service, or agent runtime. The server accepts only the four nodes above in that order and does not execute model output.

## Current implementation scope

- Workflow definitions are owner-scoped and may be associated with an owner-scoped project. That association is immutable after creation. The server, not a client-supplied label, validates ownership and project state.
- Definitions associated with active projects may be changed and run. Definitions and run history associated with archived projects remain readable, while definition changes, new runs, and deletion are rejected. Owners can still request cancellation of an active run after the project is archived.
- A run accepts bounded text input, applies the stored prompt template, sends the resulting text through the configured provider-neutral AI interface, and streams generated text to the browser with Server-Sent Events (SSE). KFive does not silently select another provider.
- Input, output, run metadata, the full workflow-definition snapshot, and a bounded lifecycle timeline are persisted in MongoDB. The snapshot includes the prompt template and system prompt used by the run. Run lists are paginated summaries; owner-scoped detail returns the retained input, output, metadata, and timeline.
- An owner can request cancellation of an active run and explicitly delete a terminal run. Active runs and archived-project history cannot be deleted.
- A workflow definition with retained run history cannot be deleted until its terminal runs are deleted. Definitions belonging to archived projects remain read-only until the project is restored.
- Project deletion is non-cascading. If the associated project is already gone, retained terminal runs and then the run-free workflow definition remain owner-deletable so they do not permanently consume retention.
- Model output is always inert text. It is displayed and stored, never evaluated or interpreted as a command, authorization, tool call, workflow definition, or instruction to another subsystem.

The production browser path has passed local Ollama success, real UI cancellation, MongoDB history/detail, deletion, and backend-restart persistence. See [the live verification record](../output/verification/workflow-live.md).

## API

All routes require authentication and are mounted under `/api/v1/workflows`.

| Method | Route | Purpose |
| --- | --- | --- |
| `GET` | `/` | List up to 100 owner-scoped definitions, optionally filtered by `projectId` |
| `POST` | `/` | Create an owner-scoped definition in workspace or active-project scope |
| `GET` | `/:workflowId` | Read one owner-scoped definition |
| `PATCH` | `/:workflowId` | Update one definition; its project association cannot change |
| `DELETE` | `/:workflowId` | Delete a definition only after its run history is removed; archived-project definitions are rejected |
| `GET` | `/:workflowId/runs?page=1` | List one page of owner-scoped run summaries |
| `GET` | `/:workflowId/runs/:runId` | Read retained input, output, metadata, and timeline for one run |
| `POST` | `/:workflowId/runs` | Start the provider-neutral SSE text run from `{ "input": "..." }` |
| `POST` | `/:workflowId/runs/:runId/cancel` | Idempotently request cancellation, including safe shutdown of an already-active archived-project run |
| `DELETE` | `/:workflowId/runs/:runId` | Delete one terminal run; active and archived-project runs are rejected |

## Fixed graph contract

The only accepted topology is one `Input` node followed by one `Prompt` node, one `LLM` node, and one `Output` node. Connections, node kinds, ordering, positions, and configuration shapes are validated on the server. The prompt template must include the fixed `{{input}}` placeholder exactly once. The slice does not accept alternate branching, loops, arbitrary node graphs, or executable node payloads.

The following remain outside this slice:

- tools, shell commands, code runners, agents, or subprocesses;
- RAG, knowledge, document, PDF, OCR, or repository nodes;
- HTTP/webhook, filesystem, database, email, or third-party action nodes;
- branching, loops, parallel paths, schedules, triggers, retries, variables, or multi-model orchestration; and
- treating generated text as code, structured authorization, or an action request.

Adding any of those capabilities requires a separately designed and reviewed vertical slice. A provider returning tool-call-shaped or code-shaped text does not change this boundary.

## Limits and lifecycle

- Submitted input, stored prompt templates, and stored system prompts are each limited to 16 KiB of UTF-8 text.
- The template must contain `{{input}}` exactly once; after substitution, the rendered user prompt is limited to 32 KiB.
- Persisted output is limited to 256 KiB. Output beyond the bound is not retained as a successful result.
- A run uses the validated `AI_TIMEOUT_MS` provider deadline (30 seconds by default).
- Each owner may store at most 100 workflow definitions. The current source enforces admission with private immutable slots and a unique owner/slot Mongo index. The definition and slot share one atomic insert; only slot collisions are retried. Existing un-slotted definitions reserve capacity without being rewritten. The local kind backend received this change after old writers drained and the enforcing index was installed on 2026-12-11; other deployments still require the same rollout gate.
- Each owner may retain at most 500 workflow runs. The current source enforces this with a separate unique owner/slot Mongo index and atomic run/slot insertion. Existing history reserves capacity without rewriting snapshots. The local kind backend received the enforcing index and code on 2026-12-11; HTTPS acceptance reached 500, rejected two additional runs, and admitted a replacement after terminal deletion. Other deployments still require the stopped-old-writer rollout gate below.
- History is exposed in pages of at most 50 summaries and at most ten pages.
- Each run retains at most 50 lifecycle timeline events.
- The local kind backend runs one replica of `kfive-ai-backend:workflow-utf8-20261211`. That image enforces one active Workflow run per owner in process memory. The cross-process behavior below has passed isolated source acceptance and awaits deployment. [Kind rollout](../output/verification/workflow-utf8-kind-rollout.json).

### Run coordination in the current source

A partial unique MongoDB index allows each owner one run in `queued`, `running` or `cancel-requested` across all their workflows and projects. A competing start receives `WORKFLOW_RUN_BUSY`. The executor atomically changes the run from `queued` to `running` and acquires a 15-second lease before contacting the provider. It checks for renewal every 500 milliseconds. MongoDB measures expiry using its own clock.

Any API process can record a cancellation request. The run keeps its active slot while the request is pending. A local executor aborts its provider stream immediately. A remote executor detects cancellation when its renewal fails, aborts the provider stream and records `cancelled` if its lease still permits the write. Repeated cancellation requests share the same history event. A provider can continue upstream computation after its HTTP client disconnects.

Startup recovery and a 30-second periodic check mark expired active runs `interrupted`. Active records without a lease, including newly queued and older records, get a grace period of twice the configured provider timeout with a 60-second minimum. A resumed executor discards late provider events after its deadline. MongoDB checks lease freshness again before accepting its terminal write. Recovery never replays provider work.

Run admission first inserts a private queued record that reserves owner capacity. It writes the run ID as an opaque version on the definition if the snapshot revision still matches, then publishes the queued record. Only a published run can reach the provider. Definition edits and deletion read the version before checking active runs or history on the MongoDB primary. Their final write must match both the original revision and admission version. A stale request receives a conflict and can retry from the current definition.

Recovery deletes abandoned provisional rows after the unclaimed-run grace period. Their timestamps originate on the API host, so clock skew can affect cleanup timing. Publication requires the same provisional row to exist. Before rolling back to an older writer, drain active work and confirm that no provisional rows remain. Project-scoped run admission conditionally matches the active, owned project on the primary before publication. If archive wins, the provisional run is discarded. An admission ordered first may finish after archive. Whole-deployment acceptance and project coordination for other mutations remain open. Agent execution uses its own controls. Durable dispatch, provider resumption and a shared GPU queue remain outside this implementation.

## Privacy

Workflow input, generated output, prompt templates, and system prompts are stored in application-readable plaintext so definitions can be edited and run details can be displayed. Every run snapshots the full definition, retaining another plaintext copy of the template and system prompt used for that run. The rendered prompt/input and system prompt are sent to the explicitly configured AI provider; with a remote provider, that content leaves the KFive host. Owner-scoped API authorization and terminal deletion do not provide secure erasure, application-level field encryption, redaction, or an age-based retention policy, and database operators or backup readers may still be able to access retained content.

Do not place secrets, credentials, regulated data, or other sensitive content in workflow inputs, templates, or system prompts. Restrict access to the provider, MongoDB, and backups and use appropriate storage and transport encryption for the deployment.

## Remaining verification

The local workspace critical path has passed browser definition management, authenticated configured-provider SSE, success, cancellation, MongoDB history/detail, terminal deletion, and backend-restart persistence. Local kind HTTPS checks also cover both quota boundaries, second-owner isolation, successful project execution, archived-project write rejection, owner cancellation after archive, and cleanup. The project success check used a loaded Phi3 model. All ten pages of retained history passed exact-ID traversal in local kind. The compiled backend separately passed the 30-second timeout and 256 KiB output limit using a loopback HTTP provider fixture, including a four-byte character split across two writes. The kind backend runs the image containing the UTF-8 fix and passes the quota and project checks on that image. [Verified rollout](../output/verification/workflow-utf8-kind-rollout.json). External provider acceptance, whole-server multi-replica acceptance and remote deployment remain open. External-provider smoke tests require explicit opt-in because they can incur charges.

## Initial fixed-text verification

- 33 focused backend model/service/route tests passed.
- 18 focused frontend Workflow/model/transport/Nginx tests passed.
- Frontend and backend production builds passed.
- The deployed production browser passed success, durable cancellation readiness, cancellation reconciliation, cleanup, and restart persistence on 2026-09-21.


## Definition quota rollout

Before deploying the new writer, stop and drain every API or script that can create workflow definitions, including older replicas. Take the normal Mongo backup and inspect the intended database through the approved environment:

```sh
node scripts/migrations/20261210-workflow-quota-index.cjs
node scripts/migrations/20261210-workflow-quota-index.cjs --apply
```

Inspection is read-only and exits nonzero if the exact enforcing index is absent. Application creates only the additive unique partial index; it does not rewrite or delete workflows. Repeat inspection must report `valid:true`. Existing definitions count toward the 100-definition limit across all projects; owners already at or above the limit retain their data but cannot add definitions. A missing or incompatible index makes new admissions unavailable. Retain the index and private fields on rollback; resuming old writers removes the concurrency guarantee, so keep creation stopped until all writers again use the enforcing implementation. Never use `syncIndexes` or drop unrelated indexes as part of this migration.

The source implementation passed 44 focused Workflow tests and isolated real-Mongo acceptance: eight independent repository processes competing for four remaining slots admitted exactly four definitions and rejected 28 attempts. Legacy records were unchanged; deletion freed capacity, a second owner had independent capacity, and Mongo restart preserved enforcement. See [quota evidence](../output/verification/workflow-quota-live.json). Run `node scripts/verify-workflow-quota-live.cjs --allow-live-test` after building the backend to reproduce with the local Mongo Docker image. Authenticated API acceptance also passes real registration/token middleware, concurrent 99-to-100 admission, quota error responses, second-owner read/delete/list isolation, private slot omission, exact definition persistence through API restart, and deletion/reuse. The launcher uses the compiled production app and isolated Mongo without provider calls, queue workers or background execution; it is not whole-server startup acceptance. The local kind rollout installed both enforcing indexes. Each additional deployment must drain its own old writers before enabling the new ones.


## Run retention quota rollout

The 500-run quota has its own additive index migration. Stop all older writers before deploying new run creation code, take a backup, and run inspection/application against the intended Mongo database:

```sh
node scripts/migrations/20261210-workflow-run-quota-index.cjs
node scripts/migrations/20261210-workflow-run-quota-index.cjs --apply
```

Repeat inspection must report `valid:true`. No run snapshots or histories are rewritten or deleted; existing owners at or above 500 retain their records and cannot add runs. The index must remain on rollback, and legacy writers must remain stopped to retain the guarantee. All statuses, projects and workflow definitions share the owner retention quota. Only successful terminal-run deletion releases its capacity; cancellation or status changes alone do not. Missing/incompatible indexes make admission unavailable. Atomic quota rejection releases the service's local execution lease, retains its quota error classification, and makes no provider call. The SSE execution route has already opened its response when execution admission occurs, so late quota rejection is an SSE error rather than a new HTTP status.

Verification passes 56 focused Workflow tests, build/lint, and isolated real Mongo acceptance with eight independent production-repository processes: 496 legacy snapshots left four slots, exactly four requests succeeded and 28 were rejected. Active-run deletion was refused, terminal deletion released a slot, another owner retained independent capacity, and Mongo restart preserved enforcement. See [run quota evidence](../output/verification/workflow-run-quota-live.json). Reproduce with `node scripts/verify-workflow-run-quota-live.cjs --allow-live-test` after building the backend. Authenticated full-quota run-route acceptance also passes: repeated SSE quota errors with lease release, second-owner rejection, private-slot omission, 50-entry pagination with total 500, active deletion refusal, exact detail across API restart, and terminal API deletion followed by repository refill. Successful provider execution and whole-server startup are outside this fixture. The local kind deployment also passed both HTTPS quota boundaries with the configured Ollama provider. That kind verification used the single-replica backend.

## Active-owner execution rollout

For a deployment adopting cross-process Workflow execution, perform these steps in order.

1. Pause new runs, let active provider requests finish, and stop every old Workflow writer before starting the new backend. Include API processes, scripts and any startup or periodic recovery process. An old recovery process can interrupt an active run owned by a new executor.
2. Take a MongoDB backup. With `MONGODB_URL` set to the intended database, inspect the active-owner index and check the reported `conflictingOwners` count. Inspection exits nonzero when the required index is absent. If any owner has multiple active runs, reconcile the histories before proceeding. The migration refuses to apply in that state.
3. Apply the additive index, then repeat inspection. Require `valid:true` for `workflow_run_active_owner_unique_v1` and verify the definition and run retention indexes above before enabling writers.

```sh
node scripts/migrations/20261211-workflow-active-owner-index.cjs
node scripts/migrations/20261211-workflow-active-owner-index.cjs --apply
node scripts/migrations/20261211-workflow-active-owner-index.cjs
```

4. Start one replica of the new backend and verify run admission, cancellation and retained history through that deployment. The migration adds an index and preserves run records. For rollback, drain the new writer and any active leases first, retain the indexes, and keep a single old replica while using its process-local behavior.

## Repeat cross-process acceptance

Build the backend and run the opt-in verifier from the repository root on a host with Docker and the local MongoDB image.

```sh
npm run build:backend
node scripts/verify-workflow-run-quota-live.cjs --allow-live-test --two-apis
node scripts/verify-workflow-run-quota-live.cjs --allow-live-test --definition-races
```

On 2026-12-12, two independent copies of the compiled production API shared a disposable MongoDB and loopback HTTP provider. Authenticated requests raced two different workflows for the same owner. Exactly one reached the provider, and a second owner completed independently. Cancellation through the peer held the slot while the executor was paused. After the executor resumed, the provider connection closed, both APIs read one terminal cancellation, and the owner could start another run.

A peer restart invoked the production Workflow recovery method and preserved a fresh lease. After the suspended executor's lease expired, another restart recovered exactly one interrupted run and the owner completed a replacement. Buffered provider output produced no late SSE delta or completion when the original executor resumed. Recovery also preserved a fresh unclaimed record and interrupted an old lease-less record without calling the provider. The verifier removed its temporary resources and checked the Docker volume inventory. The test exercises Workflow routes and recovery in API processes. Kubernetes rollout and whole-server background services require separate acceptance. [Two-API results](../output/verification/workflow-two-api-live.json).

## Repeat the populated backup drill

The verifier creates two disposable, network-isolated MongoDB instances using the local `mongo:7.0` image. It dumps synthetic Workflow records from the first and restores them into the second. It compares BSON collection hashes and full index specifications, then exercises uniqueness, cancellation and slot reuse on the restored collections. Both containers keep the database files in memory. [Restore results](../output/verification/workflow-populated-backup-restore.json).

```sh
npm run build:backend
node scripts/verify-workflow-backup-restore.cjs --allow-live-test --populated
```

## Repeat local kind acceptance

Point `KFIVE_KIND_TLS_CERT_FILE` at the trusted local certificate for `kfive.local`. The checks target the `kind-kfive` context and the HTTPS listener on loopback port 8088. They register temporary users, use the configured local Phi3 model and remove their fixtures. The boundary check seeds 98 definitions and 499 terminal runs directly in MongoDB under a new owner. It exercises admission, overflow and slot reuse through HTTPS.

```sh
node scripts/verify-kind-workflow-quota-live.cjs --allow-live-test --boundaries
node scripts/verify-kind-workflow-quota-live.cjs --allow-live-test --project
```

[Quota results](../output/verification/workflow-quota-boundaries-kind-live.json) · [Project results](../output/verification/workflow-project-kind-live.json)

To verify the provider limits against the compiled backend, run the following from the repository root. The verifier starts a loopback HTTP provider and a disposable MongoDB instance, authenticates through the app, compares streamed and persisted bytes, and checks upstream socket closure on timeout and overflow.

```sh
npm run build:backend
node scripts/verify-workflow-run-quota-live.cjs --allow-live-test --provider-limits
```

[Provider limit results](../output/verification/workflow-provider-limits-live.json)
