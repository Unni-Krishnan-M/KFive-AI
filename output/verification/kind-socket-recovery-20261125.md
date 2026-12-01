## Kind socket recovery and current-boot verification — 2026-11-25

The guarded recovery tool restored the missing ownership marker in the existing empty root-owned Ollama socket directory after checking the exact kind node, read-only bind mount, stopped bridge, and absence of unexpected consumers. The directory inode stayed `58:153`; the cluster was not recreated. Starting the existing bridge restored its health endpoint and backend Unix-socket access to all five installed host Ollama models.

Current runtime evidence supersedes the earlier unavailable-deployment observation: all seven core pods are Ready and ingress `/api/v1/health` returns healthy. The importer boot unit is enabled and active; its installed script matches the repository SHA-256. Current-boot journal evidence shows socket provisioning completed at 07:46:35 UTC, before kubelet became active at 07:46:36, following node startup at 07:46:29. The tmpfs retains noexec/nosuid/nodev, 1 MiB, directory 10001:10002:770, and socket 10001:10002:660. All five PVC UIDs match the earlier recorded identities.

All 14 socket recovery/lifecycle/manifest tests pass outside the sandbox. This turn repaired the bridge and inspected the already completed node boot; it did not initiate another node restart or verify application-data contents. It does not establish current-source deployment, authenticated inference/import acceptance, host-reboot persistence of the Ollama bridge, Notebook AppArmor recovery, or remote/multi-node acceptance. Those and the remaining platform requirements stay open.

Installed provisioner SHA-256: `149747428a276188cee465a115059645d8035e5259f39f7c3cbab243cf817610`.

Backend model listing returned HTTP 200: `qwen2.5-coder:7b`, `qwen3:8b`, `llama3.1:8b`, `all-minilm:22m`, `phi3:latest`.

Reproduction: `node scripts/recover-kind-ollama-socket.cjs` inspects only; `--apply` is a one-time guarded repair for the specific empty orphan state, not a routine setup command. Already-owned directories intentionally fail its orphan precondition. Normal setup continues to use `scripts/kfive-kind-up.sh`.
