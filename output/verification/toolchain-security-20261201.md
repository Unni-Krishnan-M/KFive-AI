# Toolchain security checkpoint

## Vite/Vitest toolchain security migration — 2026-12-01

Upgraded frontend tooling to Vite 8.4.0, Vitest/coverage-v8 5.1.2, React plugin 6.3.0 and PWA plugin 2.0.0. Removed the obsolete Vite 5 peer resolution through dependency deduplication. Declared the supported Node range (22.12+ on 22.x, 24.x, or 26+) in root/frontend manifests and README. Made Node types explicit for the existing source tests and migrated the rejected object-form chunk configuration to a Rolldown chunk function.

Final full npm audit reports 18 advisories: 16 moderate, 2 low, zero high and zero critical. This supersedes the earlier full-graph security snapshot, not its production-only snapshot. Remaining advisories still require review; this is not a clean audit or a deployed-image scan.

Verification after deduplication: frontend 23 files / 164 tests, backend 86 suites / 681 tests, code-runner 30 tests, tooling regression command, all workspace lint and all three builds pass. PDF coverage on the upgraded runner also passes its existing 80% thresholds (88.26% lines, 86.81% statements, 83.43% branches, 100% functions). Production build generates 43 PWA precache entries. Backend fixtures required approved local socket access after sandbox EPERM failures; the authorized rerun passed. The build retains a nonfatal warning about future native-config support for __dirname.

No new image rollout or browser acceptance has been performed for this toolchain. Next: verify the generated application in Chrome, rebuild/roll out patched images with preserved resource identities, and continue the remaining platform roadmap. The goal remains active.

References: [Vite migration](https://vite.dev/guide/migration), [Vitest migration](https://vitest.dev/guide/migration/).

[Audit snapshot](toolchain-security-20261201-audit.json)
