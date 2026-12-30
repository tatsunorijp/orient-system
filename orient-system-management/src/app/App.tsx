import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router";
import { ThemeProvider, type createThemeController } from "../design-system";
import { useSessionSync } from "../features/auth";
import { CatalogPage } from "../features/catalog";
import { copy } from "./copy";
import { ProtectedLayout } from "./layouts/ProtectedLayout";
import { PublicLayout } from "./layouts/PublicLayout";
import { Configuration } from "./providers/Configuration";
import { ErrorBoundary } from "./providers/ErrorBoundary";
import { account, dashboard, login, products } from "./router/paths";
import { LoginRoute, AccountRoute, SessionGuard } from "./router/SessionGuard";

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
  useSessionSync(client);
  return (
    <ErrorBoundary>
      <ThemeProvider controller={theme}>
        <QueryClientProvider client={client}>
          <BrowserRouter>
            <Routes>
              <Route path="/" element={<Navigate to={dashboard} replace />} />
              <Route element={<PublicLayout />}>
                <Route path="*" element={<NotFound />} />
              </Route>
              <Route element={<Configuration />}>
                <Route path={login} element={<LoginRoute />} />
                <Route element={<SessionGuard />}>
                  <Route element={<ProtectedLayout />}>
                    <Route path={account} element={<AccountRoute />} />
                    <Route path={products} element={<CatalogPage />} />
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
