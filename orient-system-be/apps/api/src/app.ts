import {
  CatalogRequestError,
  catalogPreflight,
  catalogStreamLimit,
  menuRoutes,
  createMenu,
  createMedia,
  mediaRoutes,
  categoryRoutes,
  createCategories,
  createProducts,
  productRoutes,
} from "./modules/catalog/index.ts";
import { IdempotencyError } from "./modules/idempotency/index.ts";
import { Hono } from "hono";
import {
  createAccess,
  accessRoutes,
  AccessError,
} from "./modules/access/index.ts";
import {
  HttpError,
  observeRequest,
  errorResponse,
  type AppEnv,
} from "./shared/http.ts";
import { managerPolicy, requireSession } from "./shared/manager.ts";

export function createApp() {
  const app = new Hono<AppEnv>();
  app.use("*", observeRequest);
  app.onError((error, c) => {
    const code =
      error instanceof AccessError ||
      error instanceof CatalogRequestError ||
      error instanceof IdempotencyError ||
      error instanceof HttpError
        ? error.code
        : "SERVICE_UNAVAILABLE";
    return errorResponse(c, code, error);
  });
  app.notFound((c) => errorResponse(c, "NOT_FOUND"));

  const protect = requireSession((env, headers) =>
    createAccess(env, headers).current(),
  );
  app.use("/api/auth/*", ...managerPolicy());
  app.use(
    "/api/v1/admin/*",
    ...managerPolicy(catalogPreflight, catalogStreamLimit),
    protect,
  );
  app.route("/", accessRoutes(createAccess, protect));
  app.route("/", categoryRoutes(createCategories));
  app.route("/", productRoutes(createProducts));
  app.route("/", menuRoutes(createMenu));
  app.route("/", mediaRoutes(createMedia));
  return app;
}
