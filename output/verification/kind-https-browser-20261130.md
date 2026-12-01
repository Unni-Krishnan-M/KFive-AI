## Trusted local HTTPS and browser acceptance — 2026-11-30

The earlier HTTP login blocker is resolved on `https://kfive.local:8088`. Live TLS verification succeeds with the local certificate, public origin and CORS agree, and all seven core pods are Ready. Real Chrome, without certificate-error bypass or insecure-origin overrides, passes login, Knowledge 50+1 cursor pagination and back navigation, Knowledge/Benchmark viewport bounds at 1440/768/375, authenticated reload, and zero page runtime errors. The exact fixture account and 51 metadata-only sources were deleted and absence verified.

Added a declarative `k8s/local-tls` overlay and `kind:up -- --with-local-tls` support for subsequent core deployments with an existing validated TLS Secret. Normal setup now refuses an HTTP downgrade before mutations, pins kubectl to kind-kfive, and refuses unsupported TLS/observability/GitOps combinations. Four TLS tests and six existing Kubernetes contracts pass. Read-only live comparison proves the overlay's routes, origin and certificate mount match the current deployment; the complete setup command was not rerun against application images.

The certificate is locally trusted, not public-domain/remote TLS acceptance. Automatic renewal, certificate rotation and additional ingress routes remain open. RAG ingestion is unavailable in this deployment; these browser checks prove metadata history navigation, not indexing. Benchmark worker execution, Notebook isolation, remote-provider/cluster gates, visual-baseline comparison and accessibility acceptance remain incomplete. The full goal stays active.

[Browser evidence](output/verification/kind-frontend-live.json) · [Overlay comparison](output/verification/kind-tls-overlay-live.json).
