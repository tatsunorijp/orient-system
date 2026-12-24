import { Navigate, Outlet, useLocation, useOutletContext } from "react-router";
import { useSession } from "../../features/auth";
import type { ApiClient } from "../../shared/api/client";
import { copy } from "../copy";
import { Loading, Failure } from "../layouts/PublicLayout";
import { login, safeReturnTo } from "./paths";

export function SessionGuard() {
  const { pathname } = useLocation();
  const session = useSession(useOutletContext<ApiClient>());
  switch (session.status) {
    case "pending":
      return <Loading message={copy.checking} />;
    case "error":
      return (
        <Failure
          message={session.forbidden ? copy.access : copy.unavailable}
          retry={session.retry}
        />
      );
    case "denied":
      return (
        <Navigate
          to={login}
          replace
          state={{ returnTo: safeReturnTo(pathname), expired: session.expired }}
        />
      );
    case "verified":
      return <Outlet />;
  }
}
