import {
  Navigate,
  Outlet,
  useLocation,
  useNavigationType,
  useOutletContext,
} from "react-router";
import { AccountPage, LoginPage, useSession } from "../../features/auth";
import { CatalogPage } from "../../features/catalog";
import { copy } from "../copy";
import { Brand } from "../layouts/Brand";
import { Loading, Failure } from "../layouts/PublicLayout";
import { login, safeReturnTo } from "./paths";

type Access = ReturnType<typeof useSession>;
type Verified = Extract<Access, { status: "verified" }>;

function failureMessage(session: Extract<Access, { status: "error" }>) {
  if (session.signOutFailed) return copy.logoutUnknown;
  return session.forbidden ? copy.access : copy.unavailable;
}

export function LoginRoute() {
  const { state } = useLocation();
  const session = useSession(
    useNavigationType() === "REPLACE" ? "redirect" : "login",
  );
  if (session.status === "verified")
    return <Navigate to={safeReturnTo(state?.returnTo)} replace />;
  return (
    <LoginPage
      brand={<Brand />}
      checking={session.status === "pending" ? copy.checking : undefined}
      failure={
        session.status === "error"
          ? { message: failureMessage(session), retry: session.retry }
          : undefined
      }
      expired={
        session.status === "denied" && session.expired
          ? copy.expired
          : undefined
      }
    />
  );
}

export function SessionGuard() {
  const { pathname } = useLocation();
  const session = useSession();
  switch (session.status) {
    case "pending":
      return <Loading message={copy.checking} />;
    case "error":
      return (
        <Failure message={failureMessage(session)} retry={session.retry} />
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
          context={session}
          key={[
            session.session.user.id,
            session.session.user.role,
            session.session.expiresAt,
          ].join(":")}
        />
      );
  }
}

export function useVerifiedSession() {
  return useOutletContext<Verified>();
}

export function CatalogRoute() {
  const { session } = useVerifiedSession();
  return <CatalogPage role={session.user.role} />;
}

export function AccountRoute() {
  const { session, signOutFailed } = useVerifiedSession();
  return <AccountPage user={session.user} signOutFailed={signOutFailed} />;
}
