import type { Bindings } from "../../env.ts";
import { runOperation } from "../../shared/failure.ts";
import { accessOperations } from "./application/access.ts";
import { findCurrent, issue, signOut } from "./infrastructure/auth.ts";
import { capture, limitLogin } from "./infrastructure/login.ts";
import { profiles } from "./infrastructure/profiles.ts";

export {
  AccessError,
  administrators,
  type ActorContext,
} from "./domain/policy.ts";
export { accessRoutes } from "./presentation/routes.ts";
export { currentPermission } from "./infrastructure/session.ts";
export { cleanup } from "./infrastructure/login.ts";

export function createAccess(env: Bindings, headers: Headers) {
  return accessOperations({
    login: {
      capture: (email) =>
        runOperation("database", () => capture(env.DB, email)),
      issue: (input, attempt) => issue(env, input, attempt),
    },
    profiles: profiles(env.DB),
    readSession: () => findCurrent(env, headers),
    allowLogin: (source) =>
      runOperation("database", () => limitLogin(env.DB, source)),
    revokeSession: (id) =>
      runOperation("session_revocation", () => signOut(env, headers, id)),
  });
}
