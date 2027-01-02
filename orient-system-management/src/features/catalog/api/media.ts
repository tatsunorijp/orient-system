import { mediaPath } from "../../../shared/api/catalog";
import { canonicalId, hasFields } from "./fields";
import { mediaUrl } from "./products";
import type { WriteAction } from "../../operations";

export function uploadImage(
  file: Blob,
  origin: string,
  commit: (key: string) => undefined,
): WriteAction<string> {
  return {
    method: "POST",
    path: mediaPath,
    file,
    commit,
    decode(body) {
      if (
        !hasFields(body, ["data"]) ||
        !hasFields(body.data, ["key", "url", "contentType", "sizeBytes"])
      )
        return;
      const { key, url, contentType, sizeBytes } = body.data;
      if (
        canonicalId(key) &&
        url === mediaUrl(origin, key) &&
        contentType === file.type &&
        sizeBytes === file.size
      )
        return key;
    },
  };
}
export function deleteImage(
  key: string,
  commit: () => undefined,
): WriteAction<void> {
  return {
    method: "DELETE",
    path: `${mediaPath}/${key}`,
    decode: "empty",
    commit,
  };
}
