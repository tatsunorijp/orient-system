import type { Bindings } from "../../env.ts";
import { accessOperations } from "./application/access.ts";
import { issue, signOut } from "./infrastructure/auth.ts";
import { capture, limitLogin } from "./infrastructure/login.ts";
import { profiles } from "./infrastructure/profiles.ts";
import { findCurrent } from "./infrastructure/session.ts";

export { AccessError, type ActorContext } from "./domain/policy.ts";
export { accessRoutes } from "./presentation/routes.ts";
export { cleanup } from "./infrastructure/login.ts";

export function createAccess(env: Bindings, headers: Headers) {
  return accessOperations(
    {
      findCurrent: () => findCurrent(env, headers),
      allowLogin: (source) => limitLogin(env.DB, source),
      capture: (email) => capture(env.DB, email),
      issue: (input, attempt) => issue(env, input, attempt),
      revoke: (id) => signOut(env, headers, id),
    },
    profiles(env.DB),
  );
}
