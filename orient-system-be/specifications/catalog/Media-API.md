# BE-05 — Catalog media and product image association

Status: active implementation context, not implemented. BE-04 and FE-04.1 are merged. Read [Models](Models.md), [Contracts](Contracts.md), [cross-resource recovery](Media-Recovery.md) and [acceptance](Testing-BE-05.md). The permanent [API contract](../../documents/API-Contract.md), [persistence decision](../../documents/004-catalog-persistence.md) and [idempotency decision](../../documents/005-idempotency.md) remain authoritative for existing operations.

## Scope and HTTP contract

Implement the four already planned media routes below, plus the deferred image association in the existing POST/PATCH product operations. No Manager, storefront, menu read/reorder, category image, gallery, variants, image editing or other attachment types in this phase.

| Method and path (relative to /api/v1) | Request                                    | Success                 | Access                                  |
| ------------------------------------- | ------------------------------------------ | ----------------------- | --------------------------------------- |
| POST /admin/media                     | multipart/form-data, exactly one file part | 201 MediaUploadResponse | owner/admin                             |
| GET /admin/media/{key}                | No body or query                           | 200 image bytes         | authenticated active owner/admin/user   |
| DELETE /admin/media/{key}             | No body or query                           | 204 empty               | owner/admin                             |
| GET /public/media/{key}               | No body or query                           | 200 image bytes         | public only while effectively published |

Keep the existing strict error envelope, request ID, no-store policy, server authorization, exact Manager origin/CSRF, credentialed CORS and preflight rules. Require a single valid Idempotency-Key on POST and DELETE only. Extend the exact route/method allowlist, not arbitrary paths. Admin reads use existing Access middleware. Public read does not require a session, accept credentials as authorization, or reveal draft/metadata. No new public write, bucket listing, presigned URLs, custom R2 domain, r2.dev exposure or proxy for arbitrary URLs. Reject unexpected query parameters, path traversal, encoded separators, invalid/oversized keys and unsupported methods. Use server-generated UUID-shaped opaque path-segment keys for new assets, preserving valid existing keys according to the pinned catalog contract. Do not accept a caller-selected key on upload. Do not expose binary data in JSON.

The existing `mediaUploadResponse` is the authoritative shape:

```json
{
  "data": {
    "key": "a3cf85bf-b8a8-4753-b1d8-46a184430e54",
    "url": "https://api.example.com/api/v1/public/media/a3cf85bf-b8a8-4753-b1d8-46a184430e54",
    "contentType": "image/png",
    "sizeBytes": 4096
  }
}
```

The URL is stable, generated from verified installation API_ORIGIN and the canonical key. It denotes the public route, not a guarantee that the asset is currently public. Use a separate authenticated GET /admin/media/{key} for Manager previews, including uploaded/unattached or unavailable products. FE-05 owns the client-side binary transport and preview implementation; document how cookies, CORS and private cache rules apply. Do not place private bearer tokens, credentials, expiring signed parameters or arbitrary client URLs in Product.

## Upload validation and resource bounds

The confirmed file limit is 2 MiB (2,097,152 bytes), with JPEG, PNG and WebP only. Accept exactly one file field named `file`, nonempty. Reject duplicate, unknown or scalar fields, missing/invalid multipart boundaries, malformed framing, unsupported type, mismatch between declared MIME and detected file format, and invalid/truncated obvious file headers. Use a bounded signature/container check suitable for the pinned Worker runtime. Do not rely on filename, extension, declared Content-Type or byte length alone. Reject SVG, HTML, GIF, executable/non-image input and trivial signature-only payloads. Do not promise full image decoding, malware detection, metadata stripping or re-encoding from header validation. Document the actual validation boundary and test valid representative fixtures for all three formats; no large binary fixture committed without justification.

Enforce a separate bounded total multipart request size before buffering/parsing, including when Content-Length is absent or untrustworthy. Proposed initial overhead allowance: 64 KiB beyond the file limit; validate a legitimate maximum-size file plus normal multipart framing. Reject oversized input as 413 before any R2/D1 business effect. Do not change the existing 8192-byte JSON request cap. Bound part count, header sizes, memory and CPU; use existing Worker primitives/pinned dependencies, no unbounded request.formData() on an unchecked stream. Choose a single bounded buffer or a bounded streaming strategy; do not repeatedly copy the full file. Report if a necessary refinement would require a new dependency before adopting it.

Compute SHA-256 over the exact validated bytes with Web Crypto. Include detected canonical MIME, exact byte count and digest in the existing semantic fingerprint; omit multipart boundary and filename because they are not stored business data. Different framing for the same semantic input is a replay, different bytes of the same size are not. Use a generated stable key and trusted server HTTP/custom metadata. Never store image bytes, original filenames, raw bodies or secrets in D1 replay records or logs. Do not use ETag alone as an application digest.

Use 415 for an unsupported request media type, 413 for body/file limits, and 422 for invalid multipart fields or invalid image contents. Preserve existing auth and idempotency error precedence; choose and document malformed framing mapping consistent with the existing error envelope. Correct the JSON-only wording of UNSUPPORTED_MEDIA_TYPE where needed without changing its status/code. Unknown storage or database failures return sanitized 503 rather than an invented conflict. Propose a specific typed 409 such as MEDIA_IN_USE if the existing contract has no suitable reference-conflict code; document the final stable code for FE-05. A missing key, unpublished public asset or deleted metadata returns the same safe 404. A trusted active metadata row with missing or contradictory R2 content is an integrity/storage failure for authorized admin inspection; public delivery fails closed, without revealing internal diagnostics.

## Delivery and publication

Keep R2 private. Read through the Worker using D1 ready metadata and authorized/publication policy before serving bytes. Return trusted detected Content-Type, correct Content-Length and provider ETag when available, nosniff and appropriate safe response headers. Preserve request correlation. Stream from R2 instead of buffering images again where possible. Use no-store for private and initially public media: this conservative engineering default avoids relying on cache purge when a product becomes hidden or a reference changes. Document this trade-off. If conditional GET is implemented, authorize/check publication before 304; no cache hit, ETag or Range path can bypass those checks. Do not advertise unsupported ranges/HEAD/conditional behavior.

Public availability must match the existing shared visibility policy, not merely an image's existence: at least one non-deleted referencing product has enabled menu, manual availability, a non-null sale price, and either no enabled stock tracking or positive stock. Disabled inventory and low stock are handled as in the existing policy. Multiple references are allowed by the current model; any eligible product makes the shared asset public. A draft upload, inventory-only product, disabled/unavailable or zero-stock product and soft-deleted product do not publish bytes. Test unpublishing, re-publishing and mixed references. No public cost, stock, staff, internal metadata or raw provider errors. Use a small indexed existence predicate and shared domain-policy parity tests; do not implement the BE-06 public menu now. Document the boundary of concurrent reads already authorized before an unpublish; a previously downloaded image cannot be revoked.

Keep current staging Cloudflare Access policy protecting all actual API requests. The public route is an application contract; staging edge Access may still deny anonymous callers. Do not create an Access bypass, change DNS, expose an alternate hostname or alter the current public restaurant site. Real public exposure is a separately authorized release decision.

## Associate, replace or clear product images

Extend existing product creation and partial update; do not add an image-only product endpoint or change the public DTO shape. Product owns both fields. On POST omitted/null key yields both null. On PATCH omission preserves the pair; explicit null clears both; a valid ready key sets both from server-owned metadata/URL. A matching key and canonical URL with matching version is a no-op. The caller cannot write imageUrl. Name, price, stock, configuration, normalized search and order rules remain exactly as implemented in BE-04.

Validate the referenced asset belongs to this installation and is ready for association. Never attach a pending, absent, retired or deleting object, arbitrary user path, external URL, or another installation's asset. The key's uploader does not create a private per-user ownership boundary within the shared restaurant catalog: active staff read and owner/admin mutate under the existing role contract. Use the current metadata FK plus a guarded ready-state predicate in the same D1 batch. Coordinate reference validation against media deletion; a race cannot produce a dangling reference. A media association is an effective product edit only when the persisted pair changes; advance entity version/time once, not menu orderVersion. A combined patch also advances once. Preserve stale-version conflict, no-op and historical replay semantics. A replay returns the original response even after a later reference change; it must not reattach or upload anything.

Image detachment/replacement does not delete old bytes automatically. Soft product deletion retains historical references. Media DELETE is explicit and must reject while _any_ product row references the key, including soft-deleted historical rows. This is the safe default consistent with the current restrictive FK/history policy. No cascade or historical reference rewriting to force a delete. A completed delete makes the asset immediately unavailable for association and reads; physical R2 removal is a recoverable follow-up as specified in [Media-Recovery](Media-Recovery.md). Document that 204 acknowledges logical retirement, not necessarily immediate physical erasure. Never silently delete an uploaded ready asset merely because it is currently unattached; FE-05 needs time between upload and product save.

## Binding, installation and release safety

Use one private R2 bucket per installation and environment, separate local simulated bucket state and a minimal typed binding (proposed MEDIA). Follow existing env/composition and public module boundaries; only infrastructure accesses R2. Add only the required binding, not an R2 access token in runtime or frontend. Extend the exact staging example and private inventory validator deliberately for bucket name/account/jurisdiction where applicable. Reject missing, mismatched, shared, production or unexpected bucket bindings and unapproved overrides. The suggested staging naming convention is `orient-<instance>-staging-media`; names alone do not prove resource identity. Use independently verified inventory, scoped metadata access and interactive checks before any later authorized remote action. Keep example validation and CI credential-free. No actual bucket creation, deployment or remote migration in this phase task.

Review Manager CSP and current image preview constraints only as a documented FE-05 dependency; do not change Manager in BE-05. A separate future release needs approved private manifest updates, a dedicated bucket, backup/restore coordination, resource verification and explicit operator approval before exposing or using the remote binding. Keep existing Access, D1 and Worker targets intact.

## References

- [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) — conditional creation, metadata and reads.
- [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/) — strongly consistent completed operations; unresolved puts may complete later.
- [R2 local development](https://developers.cloudflare.com/r2/local-development/) — local simulated resources.
- [Worker best practices](https://developers.cloudflare.com/workers/best-practices/) — bound buffered bodies and stream large responses.
