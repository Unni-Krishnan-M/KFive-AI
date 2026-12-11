## Atomic Workflow definition quota — 2026-12-10

Replaced the production repository's unprotected workflow-definition insert with private immutable quota slots and an exact unique owner/slot index precondition. Legacy definitions reserve capacity without modification; slot and definition insert atomically, only slot collisions retry, and deletion releases capacity. Added an inspect/apply additive index migration and documented the mandatory stopped-old-writer deployment gate. The service count remains an early rejection only; the repository now provides concurrency enforcement.

All 44 focused Workflow model/service/run/route/quota tests, backend build and lint pass. Isolated real-Mongo acceptance passed eight independent production-repository processes contending for four slots: exactly four admissions and 28 rejections, unchanged 96 legacy definitions, independent owner capacity, deletion/reuse and restart enforcement. Exact fixture container/network cleanup and Docker volume preservation passed.

No deployed application database or image was changed. Authenticated API acceptance and coordinated rollout remain pending. The 500-run retention limit and execution coordination are still non-atomic/process-local; the broader master-platform goal remains active. Evidence: `output/verification/workflow-quota-live.json` and `docs/WORKFLOWS.md`.
