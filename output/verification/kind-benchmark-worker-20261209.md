# Benchmark worker checkpoint

## Kubernetes benchmark worker execution and isolation — 2026-12-09

Added the opt-in `k8s/local-benchmark` overlay and deployed a separate benchmark worker with pod-local readiness. It receives only MongoDB/Redis credential keys, no API signing secrets, no Service/HTTP port, no application PVCs or importer socket, and a read-only Ollama socket. Explicit policies allow datastore traffic; live positive-control probes verify Mongo/Redis access and Chroma/API denial. The corrected API positive control uses the permitted frontend path, since backend-to-backend Service traffic is denied by the existing policy.

The worker image `kfive-ai-backend:benchmark-worker-20261208` was built and imported with manifest `sha256:5fcafba9ad947d9bccf1f10cfe36cbf4e1f511705dc6a99d970b542090a8b832` and config `sha256:f1366729b5d77621a0c23d1187cfde2399e285ab9d28d9d1e2d4babf9fef55d3`. The December 8 guarded rollout added only the worker and three policies, verified the runtime digest and preserved PVC/Secret identities. The API/importer images remain on their prior security build.

December 9 authenticated HTTPS acceptance passed all six real Phi3 benchmark calls through the queue worker. A second owner could not list/read/stream/cancel/delete the run. Worker restart regained readiness and preserved the exact completed record. Both fixture accounts and their runs were removed; PVC/Secret identities were unchanged.

Readiness clears prior process evidence before datastore startup, refreshes only after a successful Redis heartbeat with queue/subscriber/Mongo ready, rejects stale/future timestamps and dead processes, and cannot republish after shutdown. All 17 targeted tests and rendered-manifest checks pass; backend build/lint passed before image creation. The failure-exit fix is now deployed in this worker.

This establishes the selected single-node worker execution path, not in-flight crash recovery, GPU measurement, cross-host failover, Redis rollback/restore, distributed project coordination or full platform completion. The setup script does not yet expose a benchmark flag; inherited overlay image defaults must be explicitly selected before applying to an existing pinned deployment.

[Rollout](kind-benchmark-worker-rollout-20261208.json) · [Execution](kind-benchmark-live.json) · [Network](kind-benchmark-network-20261209.json)
