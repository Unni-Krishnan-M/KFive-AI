# Patched importer checkpoint

## Patched importer HTTPS acceptance — 2026-12-08

The repository importer verifier now supports strict HTTPS via `KFIVE_KIND_TLS_CERT_FILE`, with explicit CA, hostname/SNI verification and no insecure fallback. The base HTTP overlay remains supported when no certificate is supplied; the TLS invocation is documented in `docs/KUBERNETES.md`.

Live acceptance passed on `kfive-ai-backend:security-20261201`: runtime process/socket boundary, positive-control backend reachability and importer network denial, two concurrent near-limit ZIP imports with worker sampling, three hostile archive rejections without persisted reports, second-owner isolation, importer outage/read-only access/recovery, and backend-restart persistence. Seven exact fixture identities and their reports were removed. Kubernetes PVC/Secret and existing Compose volume identities are unchanged. Syntax and whitespace checks pass.

This closes patched-image importer acceptance for this local kind deployment. Portable/multi-node isolation, broader fuzz/soak/sizing, distributed coordination and the rest of the master roadmap remain incomplete.

[Live evidence](repository-importer-security-20261208.json)
