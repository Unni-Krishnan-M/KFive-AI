# Benchmark crash checkpoint

## Kubernetes benchmark in-flight crash acceptance — 2026-12-09

Extended the HTTPS benchmark verifier with an explicit `--crash` mode. It refuses existing queued/running benchmark work, identifies the exact single Ready worker/container, and injects SIGKILL only after the disposable run emits a call-start event. It immediately reads the owned Mongo record to require an uncertain persisted in-flight call, rather than inferring that the kill occurred at the intended point.

Live acceptance passed from 14:57:49 to 14:59:13 UTC. The post-kill record showed call index 0 in flight, one call-start and zero completed calls. Normal lease/queue reconciliation reached `interrupted` with `BENCHMARK_INTERRUPTED`, without an additional call-start or completed result. The same pod's replacement container regained readiness and its restart count increased. Another worker rollout preserved the exact terminal record. Second-owner isolation passed; both exact fixture accounts and their run were removed. PVC/Secret identities remained unchanged.

Syntax and whitespace checks pass. This closes the selected same-node Kubernetes uncertain-call crash acceptance cell. It does not prove provider-side computation stopped after client death, checkpoint-resume after a completed call, cross-host failover, Redis rollback/restore, GPU measurement or the broader platform roadmap.

[Live report](kind-benchmark-crash-live.json)
