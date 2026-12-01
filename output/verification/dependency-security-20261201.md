# Dependency security checkpoint

## Compatible dependency security fixes — 2026-12-01

Updated compatible dependency resolutions, including shell-quote 1.12.0, cross-spawn 7.1.2, Engine.IO 6.6.13 and Handlebars 4.7.10. A narrowly scoped TypeScript ESLint parser override resolves minimatch 9.0.9. The shell-quote regression demonstrates the previous comment/newline serialization defect without executing unsafe shell input and passes with the update.

Verification: backend 86 suites / 681 tests, frontend 23 files / 164 tests, code-runner 30 tests, tooling security 4 tests, all workspace lint and all three builds pass. Tooling/TLS/Kubernetes combined checks passed 15 tests; npm dependency resolution and whitespace checks pass.

Final npm audit: full graph 25 advisories (2 critical, 1 high, 20 moderate, 2 low); production-only graph 6 moderate, zero high/critical. Remaining high/critical entries are tinypool, Vitest and Vite. Initial full graph was 32 (4 critical, 11 high, 15 moderate, 2 low); advisory metadata changed during the work, so this is a snapshot comparison, not a fixed-dataset reduction measurement. Both audits intentionally exit nonzero while advisories remain.

These are local dependency graph results, not deployed-image scans. Existing running images have not been rebuilt or rolled out with these dependency updates. The Vite/Vitest upgrade, remaining moderate advisories and patched-image rollout remain open; the master-platform goal remains active.

Evidence: [full audit](dependency-security-20261201-full.json), [production audit](dependency-security-20261201-production.json).
