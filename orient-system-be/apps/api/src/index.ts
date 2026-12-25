import { createApp } from "./app.ts";
import { cleanup } from "./modules/access/index.ts";
import type { Bindings } from "./env.ts";

export default {
  fetch: createApp().fetch,
  async scheduled(_event: ScheduledController, env: Bindings) {
    const start = Date.now();
    try {
      await cleanup(env.DB, start);
    } catch {
      console.error({
        action: "access.cleanup",
        instance: env.INSTANCE,
        status: "failed",
        requestId: crypto.randomUUID(),
        failure: "database",
        durationMs: Date.now() - start,
      });
      throw new Error("Access cleanup failed");
    }
  },
} satisfies ExportedHandler<Bindings>;
