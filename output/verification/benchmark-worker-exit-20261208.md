# Benchmark worker exit checkpoint

## Benchmark worker failure exit semantics — 2026-12-08

Fixed the benchmark worker entry point so database/queue startup failures, uncaught exceptions and unhandled rejections exit with status 1 after cleanup. SIGTERM/SIGINT remain clean exits when cleanup succeeds. A fatal error arriving during an already-started graceful shutdown now preserves failure status instead of being ignored; cleanup failure also exits 1.

Regression evidence: before the fix, three failure cases incorrectly returned 0 while both normal shutdown cases passed. After the fix, both worker suites pass (12 tests), including cleanup failure and fatal-during-shutdown cases. Backend build, lint and whitespace checks pass. Tests isolate process listeners and mock datastores; they do not establish live crash recovery.

This is source-level work preparing a separate Kubernetes benchmark-worker deployment. The new entry point has not been rebuilt into the deployed image. Worker deployment/readiness, live container/provider execution, cross-host failover and the remaining master-platform requirements are still open.
