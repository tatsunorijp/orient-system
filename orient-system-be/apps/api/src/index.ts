import { cleanupMedia } from "./modules/catalog/index.ts";
import { createApp } from "./app.ts";
import { cleanup } from "./modules/access/index.ts";
import { cleanupIdempotency } from "./modules/idempotency/index.ts";
import type { Bindings } from "./env.ts";

export default {
  fetch: createApp().fetch,
  async scheduled(_event: ScheduledController, env: Bindings) {
    const start = Date.now();
    const requestId = crypto.randomUUID();
    const [access, replays, media] = await Promise.allSettled([
      cleanup(env.DB, start),
      cleanupIdempotency(env.DB),
      cleanupMedia(env),
    ]);
    for (const [index, result] of [access, replays].entries()) {
      const entry = {
        action: index === 0 ? "access.cleanup" : "idempotency.cleanup",
        instance: env.INSTANCE,
        requestId,
        durationMs: Date.now() - start,
      };
      if (result.status === "rejected")
        console.error({ ...entry, status: "failed", failure: "database" });
      else
        console.info({ ...entry, status: "completed", removed: result.value });
    }
    const entry = {
      action: "media.cleanup",
      instance: env.INSTANCE,
      requestId,
      durationMs: Date.now() - start,
    };
    const failed =
      media.status === "rejected" ||
      media.value.storageFailures +
        media.value.databaseFailures +
        media.value.deferred >
        0;
    if (media.status === "rejected")
      console.error({ ...entry, status: "failed", failure: "database" });
    else if (failed)
      console.error({ ...entry, status: "incomplete", ...media.value });
    else console.info({ ...entry, status: "completed", ...media.value });
    if (access.status === "rejected") throw new Error("Access cleanup failed");
    if (replays.status === "rejected")
      throw new Error("Idempotency cleanup failed");
    if (failed) throw new Error("Media cleanup failed");
  },
} satisfies ExportedHandler<Bindings>;
