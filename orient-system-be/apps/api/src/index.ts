import { createApp } from "./app.ts";
import { cleanup } from "./modules/access/index.ts";
import { cleanupIdempotency } from "./modules/idempotency/index.ts";
import type { Bindings } from "./env.ts";

export default {
  fetch: createApp().fetch,
  async scheduled(_event: ScheduledController, env: Bindings) {
    const start = Date.now();
    const requestId = crypto.randomUUID();
    const results = await Promise.allSettled([
      cleanup(env.DB, start),
      cleanupIdempotency(env.DB),
    ]);
    for (const [index, result] of results.entries()) {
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
    if (results[0].status === "rejected")
      throw new Error("Access cleanup failed");
    if (results[1].status === "rejected")
      throw new Error("Idempotency cleanup failed");
  },
} satisfies ExportedHandler<Bindings>;
