# Benchmark setup checkpoint

## Reproducible benchmark setup and preflight guards — 2026-12-09

Added `--with-benchmark` and `npm run kind:up:benchmark`. The flag implies RAG/TLS, selects the benchmark overlay and waits for the worker rollout. Setup refuses to omit an existing benchmark-worker Deployment, refuses bridge replacement while the recovery timer/service is active, and verifies that the local backend image contains the worker and pod-local readiness entry points before Secret/bridge/workload changes.

Four executable shell-preflight tests pass, covering worker omission, RAG/TLS implication and early image validation, active-timer refusal, and unsupported GitOps combinations. Six TLS/manifest contracts pass. The existing TLS guard test now stubs systemctl and the worker lookup so it remains independent of the real host timer. Shell syntax and whitespace checks pass.

This validates setup logic and rendered contracts. The full setup command was not rerun against the live pinned cluster, so no new setup/upgrade acceptance or image migration is claimed. Existing worker execution/isolation acceptance remains recorded separately. Full host reboot, in-flight worker crash, remote failover and the broader platform roadmap remain open.
