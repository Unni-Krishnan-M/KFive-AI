## Historical RAG orphan enrollment: isolated live acceptance — 2026-12-10

The reviewed enrollment migration passed isolated real MongoDB 7 / Chroma 0.4.24 acceptance with 101 stored vectors across two metadata pages. Missing index/attestation, wrong namespace, surviving source, changed scope and mixed ownership refused registration. Valid enrollment plus repeat application produced exactly one correctly bound registry record and preserved all documents, embeddings, metadata and the owner record. Labeled fixture containers/network were removed and the Docker volume inventory was preserved. No application datastore was accessed.

The first run exposed float32 rounding in synthetic embeddings after an intentional fixture update; exactly representable values corrected the fixture and the rerun passed. This proves isolated enrollment behavior, not reconciliation of any existing user's historical data, production maintenance locking or subsequent cleanup acceptance for this migration. Explicit matched backups, independent datastore-pair/owner review and stopped writers/cleanup remain required. The broader roadmap remains active.

Evidence: `output/verification/rag-orphan-enrollment-live.json`; reproducible command: `node scripts/verify-rag-orphan-enrollment-live.cjs --allow-live-test` (requires local Docker images, built backend and Docker/network access).
