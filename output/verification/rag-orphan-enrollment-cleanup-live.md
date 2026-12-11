## Historical RAG enrollment-to-cleanup acceptance — 2026-12-10

Extended the isolated enrollment verifier to use the freshly built production RagVectorCleanup with its real Mongo registry/source lookups. Before enrollment, all 101 orphan vectors remained untouched. After reviewed enrollment, cleanup removed exactly 100 orphan vectors while preserving a published source vector, foreign-owner and malformed vectors, an unregistered control collection, and source/registry records. Later source deletion and a late orphan write were both reconciled by repeated sweeps without disturbing the protected vectors or control collection.

The real MongoDB 7 / Chroma 0.4.24 acceptance passed at 06:13:26–06:13:29 UTC. Backend build, verifier syntax and whitespace checks pass. Exact labeled fixture containers/network were removed and Docker volume inventory was preserved. Only isolated synthetic fixtures were changed; application datastores were not accessed. This closes the selected enrollment-to-cleanup integration gap, not production historical reconciliation, distributed maintenance locking, Kubernetes cleanup deployment or the broader roadmap.

Evidence: `output/verification/rag-orphan-enrollment-live.json`; command: `node scripts/verify-rag-orphan-enrollment-live.cjs --allow-live-test`.
