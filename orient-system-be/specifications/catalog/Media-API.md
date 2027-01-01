# BE-05 — Catalog media and product image association

BE-05 remains active through independent review. BE-04 and FE-04.1 are merged. Read [Models](Models.md), [Contracts](Contracts.md), [cross-resource recovery](Media-Recovery.md) and [acceptance](Testing-BE-05.md). The permanent [API contract](../../documents/API-Contract.md), [persistence decision](../../documents/004-catalog-persistence.md) and [idempotency decision](../../documents/005-idempotency.md) remain authoritative for existing operations.

## Scope and HTTP contract

BE-05 provides four media routes and image association in the existing POST/PATCH product operations. No Manager, storefront, menu read/reorder, category image, gallery, variants, image editing or other attachment types in this phase.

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

Accept one nonempty file named `file` with matching declared and detected MIME. Only static JPEG, PNG and WebP are supported. Positive dimensions must meet all three inclusive limits of **2,097,152 bytes (2 MiB), 4096 pixels per side and 12,000,000 total pixels**. Never infer format or dimensions from filename, extension or other caller declarations. Reject GIF, SVG, HEIC, HEIF, AVIF, HTML and signature-only input.

- Read dimensions from PNG IHDR. Require one header, consecutive image data and a terminal IEND. Reject animation control and frame chunks (`acTL`, `fcTL`, `fdAT`) even in isolation.
- Check JPEG SOF0–SOF3 frame and component lengths, dimensions, scan headers and terminal EOI. Support baseline and progressive JPEG. Reject duplicate frames and dimension redefinition even after the first scan.
- Check WebP RIFF length, padded chunk bounds and exactly one VP8 or VP8L frame. Any static VP8X canvas must match the encoded dimensions. Reject the animation bit, ANIM or ANMF independently. Preserve valid static transparent PNG and WebP.

Validate before durable reservation, object writes, ready metadata, business audit or successful idempotency completion. Store exact bytes without resizing, compression, format conversion or metadata stripping. Bounded structural checks skip full decoding, PNG CRCs and compressed payload validation. They cannot guarantee successful decoding or detect every malicious payload.

Bound the entire multipart stream to 2,162,688 bytes including 64 KiB of framing allowance, even when Content-Length is absent or untrustworthy. Keep the single bounded buffer, maximum 70-character boundary, 8192-byte part headers and independent 8192-byte JSON cap. Reject missing, duplicate, unknown or scalar fields and invalid boundaries.

Compute SHA-256 over the exact validated bytes with Web Crypto. Include detected canonical MIME, exact byte count and digest in the existing semantic fingerprint; omit multipart boundary and filename because they are not stored business data. Different framing for the same semantic input is a replay, different bytes of the same size are not. Use a generated stable key and trusted server HTTP/custom metadata. Never store image bytes, original filenames, raw bodies or secrets in D1 replay records or logs. Do not use ETag alone as an application digest.

Use 415 for an unsupported request media type, 413 for body/file limits, and 422 for invalid multipart fields or invalid image contents. Return 422 for malformed framing. Preserve existing authorization and idempotency error precedence. Unknown storage or database failures return sanitized 503 rather than an invented conflict. Any reference prevents deletion with 409 `MEDIA_IN_USE`. A missing key, unpublished public asset or deleted metadata returns the same safe 404. A trusted active metadata row with missing or contradictory R2 content is an integrity/storage failure for authorized admin inspection; public delivery fails closed, without revealing internal diagnostics.

## Delivery and publication

Keep R2 private. Read through the Worker using D1 ready metadata and authorized/publication policy before serving bytes. Return trusted detected Content-Type, correct Content-Length and provider ETag when available, nosniff and appropriate safe response headers. Preserve request correlation. Stream from R2 instead of buffering images again where possible. Use no-store for private and initially public media: this conservative engineering default avoids relying on cache purge when a product becomes hidden or a reference changes. Document this trade-off. If conditional GET is implemented, authorize/check publication before 304; no cache hit, ETag or Range path can bypass those checks. Do not advertise unsupported ranges/HEAD/conditional behavior.

Public availability must match the existing shared visibility policy, not merely an image's existence: at least one non-deleted referencing product has enabled menu, manual availability, a non-null sale price, and either no enabled stock tracking or positive stock. Disabled inventory and low stock are handled as in the existing policy. Multiple references are allowed by the current model; any eligible product makes the shared asset public. A draft upload, inventory-only product, disabled/unavailable or zero-stock product and soft-deleted product do not publish bytes. Test unpublishing, re-publishing and mixed references. No public cost, stock, staff, internal metadata or raw provider errors. Use a small indexed existence predicate and shared domain-policy parity tests; do not implement the BE-06 public menu now. Document the boundary of concurrent reads already authorized before an unpublish; a previously downloaded image cannot be revoked.

Keep current staging Cloudflare Access policy protecting all actual API requests. The public route is an application contract; staging edge Access may still deny anonymous callers. Do not create an Access bypass, change DNS, expose an alternate hostname or alter the current public restaurant site. Real public exposure is a separately authorized release decision.

## Associate, replace or clear product images

Extend existing product creation and partial update; do not add an image-only product endpoint or change the public DTO shape. Product owns both fields. On POST omitted/null key yields both null. On PATCH omission preserves the pair; explicit null clears both; a valid ready key sets both from server-owned metadata/URL. A matching key and canonical URL with matching version is a no-op. The caller cannot write imageUrl. Name, price, stock, configuration, normalized search and order rules remain exactly as implemented in BE-04.

Validate the referenced asset belongs to this installation and is ready for association. Never attach a pending, absent, retired or deleting object, arbitrary user path, external URL, or another installation's asset. The key's uploader does not create a private per-user ownership boundary within the shared restaurant catalog: active staff read and owner/admin mutate under the existing role contract. Use the current metadata FK plus a guarded ready-state predicate in the same D1 batch. Coordinate reference validation against media deletion; a race cannot produce a dangling reference. A media association is an effective product edit only when the persisted pair changes; advance entity version/time once, not menu orderVersion. A combined patch also advances once. Preserve stale-version conflict, no-op and historical replay semantics. A replay returns the original response even after a later reference change; it must not reattach or upload anything.

Image detachment/replacement does not delete old bytes automatically. Soft product deletion retains historical references. Media DELETE is explicit and must reject while _any_ product row references the key, including soft-deleted historical rows. This is the safe default consistent with the current restrictive FK/history policy. No cascade or historical reference rewriting to force a delete. A completed delete makes the asset immediately unavailable for association and reads; physical R2 removal is a recoverable follow-up as specified in [Media-Recovery](Media-Recovery.md). Return the recorded 204 immediately after confirmed D1 retirement. Neither this request nor an authorized historical replay performs R2 HEAD or DELETE. Never silently delete an uploaded ready asset merely because it is currently unattached; FE-05 needs time between upload and product save.

## FE-05 handoff

Follow the [approved Manager workflow](../../documents/API-Contract.md#fe-05-handoff) in FE-05 only. Browser optimization and preview precede upload. The 1200–1600 pixel longest side and 100–300 KB goals are client preferences. Keep one continuous blocking LoadingModal, independent upload and save keys, exact retry bytes and the confirmed imageKey. Reconcile uncertain writes before explicit replacement or abandonment cleanup.

## Binding, installation and release safety

Use one private R2 bucket per installation and environment, separate local simulated bucket state and the typed `MEDIA` binding. Follow existing env/composition and public module boundaries; only infrastructure accesses R2. Add only the required binding, not an R2 access token in runtime or frontend. Extend the exact staging example and private inventory validator deliberately for bucket name/account/jurisdiction where applicable. Reject missing, mismatched, shared, production or unexpected bucket bindings and unapproved overrides. The suggested staging naming convention is `orient-<instance>-staging-media`; names alone do not prove resource identity. Use independently verified inventory, scoped metadata access and interactive checks before any later authorized remote action. Keep example validation and CI credential-free. No actual bucket creation, deployment or remote migration in this phase task.

Review Manager CSP and current image preview constraints only as a documented FE-05 dependency; do not change Manager in BE-05. A separate future release needs approved private manifest updates, a dedicated bucket, backup/restore coordination, resource verification and explicit operator approval before exposing or using the remote binding. Keep existing Access, D1 and Worker targets intact.

## References

- [PNG specification](https://www.w3.org/TR/png/), [JPEG T.81](https://www.w3.org/Graphics/JPEG/itu-t81.pdf) and [WebP container](https://developers.google.com/speed/webp/docs/riff_container) define header layouts and chunk or marker order.
- [OWASP file upload guidance](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html) and [Worker limits](https://developers.cloudflare.com/workers/platform/limits/) inform layered checks and resource bounds.

- [R2 Workers API](https://developers.cloudflare.com/r2/api/workers/workers-api-reference/) — conditional creation, metadata and reads.
- [R2 consistency](https://developers.cloudflare.com/r2/reference/consistency/) — strongly consistent completed operations; unresolved puts may complete later.
- [R2 local development](https://developers.cloudflare.com/r2/local-development/) — local simulated resources.
- [Worker best practices](https://developers.cloudflare.com/workers/best-practices/) — bound buffered bodies and stream large responses.
