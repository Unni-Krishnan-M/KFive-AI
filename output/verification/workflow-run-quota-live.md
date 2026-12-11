## Atomic Workflow run retention quota — 2026-12-10

Added a private immutable run quota slot and separate unique owner/slot index, enforcing the 500-run retention limit at atomic insertion. Existing history reserves capacity without rewriting snapshots; only slot collisions retry. Added inspect/apply additive migration and a mandatory stopped-old-writer rollout procedure. Service handling preserves WORKFLOW_RUN_LIMIT_REACHED after a raced admission and releases the local execution lease without selecting/calling a provider.

All 56 focused Workflow tests, backend build/lint, syntax and whitespace checks pass. Real isolated Mongo acceptance with eight independent production-repository processes admitted exactly four runs into an owner with 496 legacy snapshots and rejected 28 requests. Active deletion could not free capacity; terminal deletion/reuse, independent owner capacity, unchanged legacy records and Mongo restart enforcement passed. Exact labeled fixtures were removed and Docker volume inventory was preserved.

No application deployment or datastore was changed. Authenticated run-route acceptance and coordinated rollout remain pending; execution leases/cancellation are still process-local. The master-platform goal remains active. Evidence: `output/verification/workflow-run-quota-live.json`; rollout: `docs/WORKFLOWS.md`.
