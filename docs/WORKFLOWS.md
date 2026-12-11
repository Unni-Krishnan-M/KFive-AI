# Workflows

The local, workspace-scoped, single-backend-replica fixed-text critical path is **Implemented**. Overall Workflows remain **Experimental** because the general builder, additional nodes, distributed execution, and remote/Kubernetes acceptance are not implemented or verified. The implemented pipeline is:

```text
Input -> Prompt -> LLM -> Output
```

It is not a general-purpose workflow builder, automation service, or agent runtime. The server accepts only the four nodes above in that order and does not execute model output.

## Current implementation scope

- Workflow definitions are owner-scoped and may be associated with an owner-scoped project. That association is immutable after creation. The server, not a client-supplied label, validates ownership and project state.
- Definitions associated with active projects may be changed and run. Definitions and run history associated with archived projects remain readable, while definition changes, new runs, and deletion are rejected. Cancellation is the narrow safety exception: an already-active or orphaned run may still be cancelled or terminalized to stop provider work.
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
- Each owner may store at most 100 workflow definitions. The current source enforces admission with private immutable slots and a unique owner/slot Mongo index. The definition and slot share one atomic insert; only slot collisions are retried. Existing un-slotted definitions reserve capacity without being rewritten. This guarantee requires draining all old writers and installing the index before rollout; the deployed images have not yet received this change.
- Each owner may retain at most 500 workflow runs. The current source enforces this with a separate unique owner/slot Mongo index and atomic run/slot insertion. Existing history reserves capacity without rewriting snapshots. This requires the stopped-old-writer rollout gate below and is not yet deployed.
- History is exposed in pages of at most 50 summaries and at most ten pages.
- Each run retains at most 50 lifecycle timeline events.
- Execution coordination permits one process-local active workflow run per owner. It is not a distributed lease.

Cancellation, execution concurrency and active-run ownership still assume a single backend process. Multiple replicas can exceed the owner execution concurrency limit, and a different process cannot directly abort a provider request owned by another process. Workflow and Agent execution leases are separate process-local controls; they do not form a shared AI/GPU concurrency limit or durable GPU job queue. Startup and periodic stale-run recovery mark orphaned active records `interrupted`; they do not resume provider work. Distributed leases, durable work dispatch, cross-process cancellation, and restart-safe resumption remain future work.

## Privacy

Workflow input, generated output, prompt templates, and system prompts are stored in application-readable plaintext so definitions can be edited and run details can be displayed. Every run snapshots the full definition, retaining another plaintext copy of the template and system prompt used for that run. The rendered prompt/input and system prompt are sent to the explicitly configured AI provider; with a remote provider, that content leaves the KFive host. Owner-scoped API authorization and terminal deletion do not provide secure erasure, application-level field encryption, redaction, or an age-based retention policy, and database operators or backup readers may still be able to access retained content.

Do not place secrets, credentials, regulated data, or other sensitive content in workflow inputs, templates, or system prompts. Restrict access to the provider, MongoDB, and backups and use appropriate storage and transport encryption for the deployment.

## Remaining verification

The local workspace critical path has passed browser definition management, authenticated configured-provider SSE, success, cancellation, MongoDB history/detail, terminal deletion, and backend-restart persistence. Project archive behavior, second-owner live acceptance, live timeout/output bounds, pagination limits, external providers, multiple replicas, remote deployment, and Kubernetes remain pending. External-provider smoke tests must remain opt-in so ordinary verification cannot make billable requests.

## Source verification

- 33 focused backend model/service/route tests pass.
- 18 focused frontend Workflow/model/transport/Nginx tests pass.
- Frontend and backend production builds pass.
- The deployed production browser passed success, durable cancellation readiness, cancellation reconciliation, cleanup, and restart persistence on 2026-09-21.


## Definition quota rollout

Before deploying the new writer, stop and drain every API or script that can create workflow definitions, including older replicas. Take the normal Mongo backup and inspect the intended database through the approved environment:

```sh
node scripts/migrations/20261210-workflow-quota-index.cjs
node scripts/migrations/20261210-workflow-quota-index.cjs --apply
```

Inspection is read-only and exits nonzero if the exact enforcing index is absent. Application creates only the additive unique partial index; it does not rewrite or delete workflows. Repeat inspection must report `valid:true`. Existing definitions count toward the 100-definition limit across all projects; owners already at or above the limit retain their data but cannot add definitions. A missing or incompatible index makes new admissions unavailable. Retain the index and private fields on rollback; resuming old writers removes the concurrency guarantee, so keep creation stopped until all writers again use the enforcing implementation. Never use `syncIndexes` or drop unrelated indexes as part of this migration.

The source implementation passed 44 focused Workflow tests and isolated real-Mongo acceptance: eight independent repository processes competing for four remaining slots admitted exactly four definitions and rejected 28 attempts. Legacy records were unchanged; deletion freed capacity, a second owner had independent capacity, and Mongo restart preserved enforcement. See [quota evidence](../output/verification/workflow-quota-live.json). Run `node scripts/verify-workflow-quota-live.cjs --allow-live-test` after building the backend to reproduce with the local Mongo Docker image. Authenticated API acceptance also passes real registration/token middleware, concurrent 99-to-100 admission, quota error responses, second-owner read/delete/list isolation, private slot omission, exact definition persistence through API restart, and deletion/reuse. The launcher uses the compiled production app and isolated Mongo without provider calls, queue workers or background execution; it is not whole-server startup acceptance. The coordinated live deployment gate remains outstanding. This quota does not supply distributed execution leases or atomic run-history retention.


## Run retention quota rollout

The 500-run quota has its own additive index migration. Stop all older writers before deploying new run creation code, take a backup, and run inspection/application against the intended Mongo database:

```sh
node scripts/migrations/20261210-workflow-run-quota-index.cjs
node scripts/migrations/20261210-workflow-run-quota-index.cjs --apply
```

Repeat inspection must report `valid:true`. No run snapshots or histories are rewritten or deleted; existing owners at or above 500 retain their records and cannot add runs. The index must remain on rollback, and legacy writers must remain stopped to retain the guarantee. All statuses, projects and workflow definitions share the owner retention quota. Only successful terminal-run deletion releases its capacity; cancellation or status changes alone do not. Missing/incompatible indexes make admission unavailable. Atomic quota rejection releases the service's local execution lease, retains its quota error classification, and makes no provider call. The SSE execution route has already opened its response when execution admission occurs, so late quota rejection is an SSE error rather than a new HTTP status.

Verification passes 56 focused Workflow tests, build/lint, and isolated real Mongo acceptance with eight independent production-repository processes: 496 legacy snapshots left four slots, exactly four requests succeeded and 28 were rejected. Active-run deletion was refused, terminal deletion released a slot, another owner retained independent capacity, and Mongo restart preserved enforcement. See [run quota evidence](../output/verification/workflow-run-quota-live.json). Reproduce with `node scripts/verify-workflow-run-quota-live.cjs --allow-live-test` after building the backend. Authenticated full-quota run-route acceptance also passes: repeated SSE quota errors with lease release, second-owner rejection, private-slot omission, 50-entry pagination with total 500, active deletion refusal, exact detail across API restart, and terminal API deletion followed by repository refill. Successful provider execution and whole-server startup are outside this fixture. Coordinated live rollout remains pending; these quotas do not make execution coordination distributed.
