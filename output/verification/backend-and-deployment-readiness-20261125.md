# Combined backend gate and current deployment readiness — 2026-11-25

## Verified source gate

`npm run test --workspace backend -- --runInBand` completed successfully: **86 suites, 681 tests**, no skips reported. This covers the combined RAG recovery/cleanup, importer response contract, Benchmark lease/fencing, and retention changes in the current working tree. Temporary sockets and child-process tests required execution outside the workspace sandbox. This is a source regression gate, not a deployed-image acceptance claim.

## Read-only deployment observations

- `docker ps` shows the Compose importer running but unhealthy; the Compose backend, frontend, MongoDB, Redis, ChromaDB, and workers are stopped.
- The importer's health history reports `OCI runtime exec failed` because AppArmor cannot apply its profile (`operation not permitted`). No profile or security setting was changed.
- `kubectl --context kind-kfive get pods -n kfive` shows MongoDB, Redis, ChromaDB, frontend, and Traefik Running/Ready. Backend and repository-importer remain 0/1 with terminated/Unknown state.
- Current warning events for both affected pods report `FailedMount`: `/run/kfive-repository-importer` does not exist on the node.
- `scripts/kind-repository-socket.sh` creates a guarded 1 MiB tmpfs with fixed owner/mode and noexec/nosuid/nodev. `scripts/kfive-kind-up.sh` invokes it once via Docker exec before workload creation. No boot-persistent provisioning is installed by that script, so the `/run` mount is lost on node restart.

## Remaining action

Implement and verify guarded node-boot provisioning of the importer socket tmpfs without weakening mount ownership or flags, then prove a node restart restores backend/importer readiness while preserving application data. The host Docker/AppArmor exec failure also needs repair or a functioning target host before the normal setup/health/Notebook execution paths can be accepted. Do not treat source tests or isolated native verifier success as proof that the current deployment is healthy. Existing application data and runtime configuration were not mutated by this inspection.
