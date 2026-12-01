## Importer socket boot provisioning — 2026-11-25

The kind setup now installs a guarded, root-owned systemd oneshot that provisions and validates the importer tmpfs before kubelet on each boot. The original 1 MiB noexec/nosuid/nodev mount, ownership, socket-only contents, and symlink checks remain. Installation is repeatable, refuses foreign or modified files and writable parent directories, and changes no application volumes. Seven focused lifecycle/manifest tests pass; shell syntax and systemd unit verification pass. Lifecycle tests simulate privileged operations and are not live restart acceptance.

Live preflight found Docker exec now succeeds in the kind node, but the existing ownership marker `/tmp/kfive-kind-ollama/.kfive-owned` is absent on both host and node bind mount. The ownership guard therefore prevents installation; no cluster restart, security relaxation, marker recreation, or application-data mutation was attempted. Five existing PVC identities were recorded. Live installation/restart acceptance and deliberate recovery of the missing bridge ownership state remain open. Compose AppArmor health-probe failure is not claimed resolved. [Evidence](output/verification/importer-socket-boot-20261125.md).

Validation commands:

```sh
node --test scripts/kind-repository-socket.test.cjs scripts/repository-importer-kubernetes.test.cjs
sh -n scripts/kind-repository-socket.sh
bash -n scripts/kfive-kind-up.sh
systemd-analyze verify /tmp/kfive-repository-socket.service
git diff --check
```

Systemd verification returned 0 with sandbox socket-option warnings. Test subprocesses stalled in the sandbox; the approved unsandboxed run passed all seven tests in under one second.

PVC snapshot (unchanged; no runtime mutation):

| PVC | UID |
|---|---|
| backend-logs | 0afa2a7e-efbf-4b38-ad03-5b162941db23 |
| backend-uploads | fc76e355-a73f-4b59-852a-0e0a0d23582a |
| chromadb-data | 15669acc-da15-444f-a3f8-163c7b33f4c6 |
| mongodb-data | 8b7118aa-15fb-4d1d-b4ca-59e3ed3d6f7b |
| redis-data | 1e02c323-f984-43fe-9072-3d4e6960351f |
