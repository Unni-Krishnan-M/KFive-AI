# Patched deployment checkpoint

## Patched images deployed and browser accepted — recorded 2026-12-08

The December 1 rollout and browser reports were inspected on December 8 and both report PASS. Frontend, backend and repository importer were deployed as `security-20261201`; the running backend confirmed Engine.IO 6.6.13 on Node 22.23.2. The frontend manifest is `sha256:dc252a87cc8a1885fd13218f47aaee7622078ba9595e6f643bd5ec60fb03e46d`; backend/importer manifest is `sha256:f9b655904a9e041430ef70c08a8b79ee21e25b1dbe59f76b97de54b66d8d5d64`.

An initial digest-format mismatch triggered a successful frontend rollback. The corrected verifier proves the imported manifest-to-config mapping and checks the exact deployment image and reported runtime identity. The final rollout passed readiness and preserved all PVC/Secret identities. Chrome then passed HTTPS login, empty-upload rejection, real embedding ingestion, Phi3 answer/citation, owner isolation, 1440/768/375 viewport bounds, backend-restart persistence and UI deletion with no page runtime errors. Exact fixture accounts, sources, vectors and empty owned collections were cleaned up.

All seven core pods are Ready at the December 8 inspection; that is a current readiness observation, not a repeated full browser run. The browser pass is dated December 1. Visual baseline remains inconclusive, accessibility is unaudited, and service workers were blocked in that browser run. Image OS vulnerability scanning and importer acceptance on the patched image remain open. The host socket bridge required ownership-checked recovery after reboot; unattended recovery remains incomplete. The full platform roadmap remains active.

[Rollout](kind-security-rollout-20261201.json) · [Browser](kind-security-browser-20261201.json) · [Rollback](kind-security-rollout-digest-check-20261201.json)
