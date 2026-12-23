import app from "./modules/access/presentation/routes.ts";
import { cleanup } from "./modules/access/infrastructure/auth.ts";
import type { Bindings } from "./env.ts";

export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: Bindings) {
    await cleanup(env.DB, Date.now());
  },
} satisfies ExportedHandler<Bindings>;
