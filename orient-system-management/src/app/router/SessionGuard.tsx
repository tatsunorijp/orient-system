import { Navigate, Outlet, useLocation } from "react-router";
import { useSession } from "../../features/auth";
import { copy } from "../copy";
import { Loading, Failure } from "../layouts/PublicLayout";
import { login, safeReturnTo } from "./paths";

export function SessionGuard() {
  const { pathname } = useLocation();
  const session = useSession();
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
      return (
        <Outlet
          key={session.session.user.id + ":" + session.session.user.role}
        />
      );
  }
}
