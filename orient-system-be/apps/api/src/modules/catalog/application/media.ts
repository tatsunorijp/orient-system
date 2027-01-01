import {
  PreconditionFailed,
  type WriteContext,
  type Snapshot,
} from "../../idempotency/index.ts";
import { OperationFailure } from "../../../shared/failure.ts";
import { CatalogRequestError } from "./execute.ts";
import type { ImageInfo, StoredImage } from "../domain/image.ts";

export interface ImageStorage {
  create(image: StoredImage, file: Uint8Array<ArrayBuffer>): Promise<void>;
  read(
    image: StoredImage,
  ): Promise<{ body: ReadableStream<Uint8Array>; etag: string } | null>;
  remove(image: StoredImage): Promise<boolean>;
}

export interface MediaStore {
  inspect(
    context: WriteContext,
    info: ImageInfo,
  ): Promise<{ hash: string; completed: Snapshot | null }>;
  reserve(
    context: WriteContext,
    info: ImageInfo,
    hash: string,
  ): Promise<StoredImage>;
  finalize(
    context: WriteContext,
    image: StoredImage,
    hash: string,
  ): Promise<Snapshot>;
  find(key: string, published: boolean): Promise<StoredImage | null>;
  retire(context: WriteContext, key: string): Promise<Snapshot>;
  retired(key: string): Promise<StoredImage | null>;
}

export function hex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}

export function mediaOperations(store: MediaStore, storage: ImageStorage) {
  return {
    async upload(
      context: WriteContext,
      {
        file,
        contentType,
      }: {
        file: Uint8Array<ArrayBuffer>;
        contentType: ImageInfo["contentType"];
      },
    ) {
      const sha256 = hex(await crypto.subtle.digest("SHA-256", file));
      const info = { sha256, sizeBytes: file.byteLength, contentType };
      const { hash, completed } = await store.inspect(context, info);
      if (completed) return completed;
      let image: StoredImage;
      try {
        image = await store.reserve(context, info, hash);
        await storage.create(image, file);
      } catch (error) {
        // Another caller can win between the first lookup and either resource.
        const winner = await store.inspect(context, info);
        if (winner.completed) return winner.completed;
        throw error;
      }
      return store.finalize(context, image, hash);
    },
    async read(key: string, published: boolean) {
      const image = await store.find(key, published);
      if (!image) throw new CatalogRequestError("NOT_FOUND");
      const object = await storage.read(image);
      if (!object) {
        if (published) throw new CatalogRequestError("NOT_FOUND");
        throw new OperationFailure("storage");
      }
      return {
        body: object.body,
        etag: object.etag,
        contentType: image.contentType,
        sizeBytes: image.sizeBytes,
      };
    },
    async remove(context: WriteContext, key: string) {
      let result: Snapshot;
      try {
        result = await store.retire(context, key);
      } catch (error) {
        if (error instanceof PreconditionFailed) {
          if (error.reason === "MEMBERSHIP_CHANGED")
            throw new CatalogRequestError("MEDIA_IN_USE");
          if (error.reason === "REFERENCE_CHANGED")
            throw new CatalogRequestError("NOT_FOUND");
        }
        throw error;
      }
      // Even after a recovered acknowledgement, require a durable tombstone
      // before touching R2. Scheduled work survives a crash at either await.
      try {
        const retired = await store.retired(key);
        if (retired) await storage.remove(retired);
      } catch {
        // The logical 204 has already committed. Leave the due marker intact.
      }
      return result;
    },
  };
}
export type Media = ReturnType<typeof mediaOperations>;
