## Recovered kind application acceptance — 2026-11-25

The recovered local kind deployment passes the existing production importer verifier: two concurrent near-limit uploads, three hostile archive rejections, owner isolation, nine datastore network denials with four positive controls, importer outage/recovery, and stored-report persistence after backend restart. Seven exact fixture accounts/reports were removed; PVC/Secret and Compose-volume identities were unchanged.

The strengthened core verifier now selects `kind-kfive` explicitly, bounds kubectl calls, compares the entire saved conversation after MongoDB/backend restart, and guards cleanup by both user ID and generated email. Live frontend/readiness/Socket.IO handshake, authenticated model discovery, real Phi3 streaming, bridge restart, login persistence, and exact conversation preservation all pass. The exact test account and conversation were removed and absence verified.

These checks used backend/importer image `sha256:62f394205b20d97580ad77971506e705e84b5e20316fcc485a0283c2c0412dce`, imported November 20. They establish recovery of that deployment, not acceptance of newer RAG/Benchmark/importer source changes, a host reboot, a full browser workflow, or remote/multi-node behavior. Current-source image deployment with required quota-index rollout remains the next local deployment gate. Notebook AppArmor and external infrastructure/provider requirements remain open.

Commands completed with exit code 0:

- `node scripts/verify-repository-importer-kubernetes-live.cjs --allow-live-test`
- `node scripts/verify-kind-core-live.cjs --allow-live-test`
- `node --check scripts/verify-kind-core-live.cjs`

Core fixture ID: `6b06d38d5f1a10262a0ecad5` (deleted). Importer worker sampling observed peak 2 across 1,544 samples. Socket.IO verification is the transport handshake, not an authenticated browser session. The restart comparison uses the complete API conversation document and requires a nonempty assistant message before restart.
