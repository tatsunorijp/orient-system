import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import { hex, type ImageStorage } from "../application/media.ts";
import type { StoredImage } from "../domain/image.ts";

// R2 verifies SHA-256 during PUT and returns that checksum on subsequent
// reads. Custom metadata alone (or the ETag) cannot prove the stored bytes.
function matches(object: R2Object, image: StoredImage) {
  return (
    object.key === image.key &&
    object.size === image.sizeBytes &&
    object.httpMetadata?.contentType === image.contentType &&
    object.customMetadata?.generation === image.generation &&
    !!object.checksums.sha256 &&
    hex(object.checksums.sha256) === image.sha256
  );
}

export function imageStorage(bucket: R2Bucket): ImageStorage {
  return {
    create(image, file) {
      return runOperation("storage", async () => {
        const created = await bucket
          .put(image.key, file, {
            onlyIf: new Headers({ "If-None-Match": "*" }),
            sha256: image.sha256,
            httpMetadata: { contentType: image.contentType },
            customMetadata: { generation: image.generation },
          })
          .catch(() => null);
        const object = created ?? (await bucket.head(image.key));
        if (!object || !matches(object, image))
          throw new OperationFailure("storage");
      });
    },
    read(image) {
      return runOperation("storage", async () => {
        const object = await bucket.get(image.key);
        if (!object) return null;
        if (!matches(object, image)) {
          await object.body.cancel();
          return null;
        }
        return { body: object.body, etag: object.httpEtag };
      });
    },
    remove(image) {
      return runOperation("storage", async () => {
        const object = await bucket.head(image.key);
        if (!object) return false;
        if (!matches(object, image)) throw new OperationFailure("storage");
        await bucket.delete(image.key);
        return true;
      });
    },
  };
}
