# Local bridge recovery checkpoint

The reconciler recovered the observed empty root-owned post-reboot socket directory, preserving inode `58:118`, node `fe06a6f4a6d46d1a6c185747179f7844addda38115f47ab78152940c767634c7` and bridge `49986e16a366e70232239fcfed210d7e723aa4750e944eab57e738da11845ee5`. It started that existing bridge and verified its Unix-socket health endpoint. No cluster recreation occurred.

Installed and enabled `kfive-kind-ollama-reconcile.timer` for the existing user manager. The first service invocation returned success without restarting the healthy bridge. A controlled stop was automatically recovered; the first acceptance probe raced socket startup, while service logs recorded successful recovery. The acceptance probe now waits for socket readiness; its repeat-run report is recorded separately.

Guard tests cover missing/foreign containers, unexpected directory consumers, wrong mounts/users, privileged/capability-added containers and transitional states. The manual recovery path still requires an exited bridge. Socket lifecycle, recovery and reconciler test commands pass; systemd unit validation and whitespace checks pass.

Limits: user lingering is disabled. Pre-login recovery and full host-reboot acceptance remain unverified. The timer requires a running Docker daemon, the existing running kind node, UID 1000 and this checkout at `~/Projects/KFive-AI`. It does not create containers or verify model inference. Disable the timer and stop the service before deliberate bridge or cluster maintenance, as documented in `docs/KUBERNETES.md`.

Final repeated drill: PASS, 2026-12-08T14:45:57Z to 14:46:41Z. [Evidence](kind-bridge-timer-20261208.json).
