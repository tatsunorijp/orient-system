import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  BrowserRouter,
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
} from "react-router";
import { ThemeProvider, type createThemeController } from "../design-system";
import { copy } from "./copy";
import { ProtectedLayout } from "./layouts/ProtectedLayout";
import { PublicLayout } from "./layouts/PublicLayout";
import { Configuration } from "./providers/Configuration";
import { ErrorBoundary } from "./providers/ErrorBoundary";
import { dashboard, login } from "./router/paths";
import { SessionGuard } from "./router/SessionGuard";

function LoginPlaceholder() {
  const { state } = useLocation();
  return (
    <>
      <h1 className="text-heading-1">{copy.manager}</h1>
      {state?.expired === true && (
        <p role="status" className="text-body">
          {copy.expired}
        </p>
      )}
      <p className="text-body text-text-muted">{copy.login}</p>
    </>
  );
}

function NotFound() {
  return (
    <>
      <h1 className="text-heading-1">{copy.notFound}</h1>
      <Link
        to={dashboard}
        className="text-link-label text-link underline focus-visible:outline-focus"
      >
        {copy.goToDashboard}
      </Link>
    </>
  );
}

export function App({
  client,
  theme,
}: {
  client: QueryClient;
  theme: ReturnType<typeof createThemeController>;
}) {
  return (
    <ErrorBoundary>
      <ThemeProvider controller={theme}>
        <QueryClientProvider client={client}>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Navigate to={dashboard} replace />} />
              <Route element={<PublicLayout />}>
                <Route path={login} element={<LoginPlaceholder />} />
                <Route path="*" element={<NotFound />} />
              </Route>
              <Route element={<Configuration />}>
                <Route element={<SessionGuard />}>
                  <Route element={<ProtectedLayout />}>
                    <Route
                      path={dashboard}
                      element={
                        <h1 className="text-heading-1">{copy.dashboard}</h1>
                      }
                    />
                  </Route>
                </Route>
              </Route>
            </Routes>
          </BrowserRouter>
        </QueryClientProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
