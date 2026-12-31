# Release and component identification

Status: proposed for FE-07 / release tooling, not implemented.

The operator wants the actual running version visible in the Manager primarily for technical diagnosis. Use a product release identifier (SemVer MAJOR.MINOR.PATCH) and independently identifiable deployed Manager and API artifacts. Do not redeploy an unchanged component just to synchronize version labels. Record actual compatible component revisions in the private per-installation release inventory.

Recommended display: a discreet Información del sistema section in Mi cuenta, showing Manager version/build, API version/build (only if actually obtained from the running API) and environment where appropriate. Never infer API deployment from the Manager build. Generate build metadata from the selected release and Git revision, not manual edits in multiple files. Use an explicitly labeled unavailable/development value when metadata cannot be verified. Keep secrets, private manifests, internal resource IDs and credentials out of public metadata.

For the independently deployed customer website, retain its own build/version metadata for support; visible public version text is optional and not a required customer-facing feature. Respect its separate repository and public API contracts.

Before implementation, choose a minimal version source and authenticated API metadata contract or another verified mechanism, compatible with independent builds. Test partial deployments, rollback, local builds, mixed compatible versions and an unavailable API. Keep application release versions distinct from API path versions and entity optimistic-concurrency versions. Document actual behavior in the existing architecture/release and staging guides. No release or deployment changes are authorized by this specification.
