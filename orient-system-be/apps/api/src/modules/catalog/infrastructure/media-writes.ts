import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import {
  administrators as roles,
  currentPermission,
} from "../../access/index.ts";
import {
  createD1Write,
  inspectWrite,
  prepareWriteBatch,
  databaseTime,
  IdempotencyError,
  type Operation,
  type WriteContext,
  type WritePlan,
} from "../../idempotency/index.ts";
import { OperationFailure, runOperation } from "../../../shared/failure.ts";
import { CatalogRequestError } from "../application/execute.ts";
import type { MediaStore } from "../application/media.ts";
import { imageUrl, type ImageInfo, type StoredImage } from "../domain/image.ts";
import {
  findImage,
  projection,
  readyImage,
  retiredImage,
  unreferenced,
} from "./media-reads.ts";

const now = sql.raw(databaseTime);
const pendingWindow = 24 * 60 * 60 * 1000;
function input({ sha256, sizeBytes, contentType }: ImageInfo) {
  return { path: {}, query: {}, body: { sha256, sizeBytes, contentType } };
}

function identity(image: StoredImage) {
  return sql`object_key=${image.key} AND generation=${image.generation} AND sha256=${image.sha256}
    AND size_bytes=${image.sizeBytes} AND content_type=${image.contentType}`;
}

export function mediaStore(
  db: D1Database,
  origin: string,
  accepts: (value: unknown) => boolean,
): MediaStore {
  const store = drizzle(db);
  const upload: Operation = {
    name: "catalog.media.upload.v1",
    method: "POST",
    roles,
    status: 201,
    accepts,
  };
  const scope = ({ actor, key }: WriteContext) =>
    sql`actor_id=${actor.user.id} AND operation=${upload.name} AND client_key=${key}`;

  async function reserve(context: WriteContext, info: ImageInfo, hash: string) {
    const { actor, key } = context;
    const allowed = sql`EXISTS(SELECT 1 FROM (${currentPermission(actor, roles)}) WHERE denial IS NULL)`;
    const pending = sql`${scope(context)} AND state='pending'`;
    const fresh = sql`NOT EXISTS(SELECT 1 FROM idempotency_records WHERE actor_id=${actor.user.id}
      AND operation=${upload.name} AND key=${key} AND expires_at>${now})`;
    const candidate = crypto.randomUUID();
    try {
      await db.batch(
        prepareWriteBatch(db, [
          sql`UPDATE media_intents SET state='retired'
          WHERE ${pending} AND due_at<=${now} AND ${allowed} AND ${fresh}`,
          sql`INSERT INTO media_intents
          (object_key,generation,actor_id,operation,client_key,request_hash,sha256,content_type,size_bytes,state,reserved_at,due_at)
          SELECT ${candidate},${crypto.randomUUID()},${actor.user.id},${upload.name},${key},${hash},${info.sha256},${info.contentType},${info.sizeBytes},'pending',${now},${now}+${pendingWindow}
          WHERE ${allowed} AND ${fresh} AND NOT EXISTS(SELECT 1 FROM media_intents WHERE ${pending})
            AND NOT EXISTS(SELECT 1 FROM media_assets WHERE key=${candidate})`,
        ]),
      );
    } catch {
      // A timeout and a concurrent winner both require the same primary proof.
    }
    const row = await runOperation("database", () =>
      store.get<StoredImage & { request_hash: string }>(
        sql`SELECT ${projection},request_hash FROM media_intents
        WHERE ${pending} AND due_at>${now} AND ${allowed} AND ${fresh}`,
      ),
    );
    if (!row) throw new OperationFailure("database");
    if (row.request_hash !== hash)
      throw new IdempotencyError("IDEMPOTENCY_CONFLICT");
    if (
      row.sha256 !== info.sha256 ||
      row.sizeBytes !== info.sizeBytes ||
      row.contentType !== info.contentType
    )
      throw new OperationFailure("database");
    return { ...info, key: row.key, generation: row.generation };
  }

  function finalize(context: WriteContext, image: StoredImage, hash: string) {
    const { key, contentType, sizeBytes } = image;
    const exact = sql`${identity(image)} AND ${scope(context)} AND request_hash=${hash}`;
    const admitted = sql`${exact} AND state='pending' AND due_at>${now}`;
    const time = Date.now();
    const plan: WritePlan = {
      kind: "change",
      preconditions: [
        {
          reason: "REFERENCE_CHANGED",
          condition: sql`EXISTS(SELECT 1 FROM media_intents WHERE ${admitted})`,
        },
      ],
      writes: [
        {
          statement: sql`UPDATE media_intents SET state='ready',due_at=NULL WHERE ${admitted}`,
          expectedChanges: 1,
        },
        {
          statement: sql`INSERT INTO media_assets(key,content_type,size_bytes,created_by_user_id,created_at)
          VALUES(${key},${contentType},${sizeBytes},${context.actor.user.id},${time})`,
          expectedChanges: 1,
        },
      ],
      audit: { action: "media.uploaded", resourceId: key },
      postconditions: [
        sql`EXISTS(SELECT 1 FROM media_intents WHERE ${exact} AND state='ready')`,
        sql`${readyImage(key)} AND EXISTS(SELECT 1 FROM media_assets WHERE key=${key} AND created_at=${time})`,
      ],
      response: {
        data: { key, url: imageUrl(origin, key), contentType, sizeBytes },
      },
    };
    return createD1Write(db, upload, async () => plan).execute(
      context,
      input(image),
    );
  }

  const retire = createD1Write<{
    path: { key: string };
    query: object;
    body: null;
  }>(
    db,
    { name: "catalog.media.delete.v1", method: "DELETE", roles, status: 204 },
    async ({ path: { key } }) => {
      const image = await findImage(db, key, false);
      if (!image)
        return {
          kind: "rejected",
          error: new CatalogRequestError("NOT_FOUND"),
        };
      const exact = identity(image);
      const active = sql`${exact} AND state='ready'`;
      return {
        kind: "change",
        preconditions: [
          {
            reason: "REFERENCE_CHANGED",
            condition: sql`${readyImage(key)} AND EXISTS(SELECT 1 FROM media_intents WHERE ${active})`,
          },
          { reason: "MEMBERSHIP_CHANGED", condition: unreferenced(key) },
        ],
        writes: [
          {
            statement: sql`UPDATE media_intents SET state='retired',due_at=${now} WHERE ${active}`,
            expectedChanges: 1,
          },
          {
            statement: sql`DELETE FROM media_assets WHERE key=${key} AND ${unreferenced(key)}`,
            expectedChanges: 1,
          },
        ],
        audit: { action: "media.deleted", resourceId: key },
        postconditions: [
          sql`EXISTS(SELECT 1 FROM media_intents WHERE ${exact} AND state='retired')`,
          sql`NOT EXISTS(SELECT 1 FROM media_assets WHERE key=${key}) AND ${unreferenced(key)}`,
        ],
        response: null,
      };
    },
  );
  return {
    inspect: (context, info) => inspectWrite(db, upload, context, input(info)),
    reserve,
    finalize,
    find: (key, published) => findImage(db, key, published),
    retire: (context, key) =>
      retire.execute(context, { path: { key }, query: {}, body: null }),
    retired: (key) => retiredImage(db, key),
  };
}
