import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react";
import { useEffect } from "react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { useApiClient } from "../../shared/api/context";
import { copy } from "../copy";
import { PublicLayout } from "../layouts/PublicLayout";
import { SessionGuard } from "../router/SessionGuard";
import { dashboard, login } from "../router/paths";
import { Configuration } from "./Configuration";

afterEach(() => vi.unstubAllGlobals());

test("API-dependent public and protected routes share one client across boundary remounts", async () => {
  const client = new QueryClient();
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(new Response("missing", { status: 404 }))
    .mockResolvedValueOnce(
      Response.json({ apiBaseUrl: "https://api.example.com" }),
    )
    .mockResolvedValueOnce(
      Response.json({
        data: {
          user: {
            id: "5a26067f-82da-4993-9b8f-7df4dd45e153",
            name: "Example",
            email: "user@example.com",
            role: "user",
            isActive: true,
            lastLoginAt: null,
            createdAt: "2025-01-01T12:00:00Z",
            updatedAt: "2025-01-01T12:00:00Z",
          },
          expiresAt: new Date(Date.now() + 3600000).toISOString(),
        },
      }),
    );
  vi.stubGlobal("fetch", fetch);
  const seen = vi.fn();
  function Consumer() {
    const request = useApiClient();
    useEffect(() => {
      seen(request);
    }, [request]);
    return <p>Ready</p>;
  }
  function mount(path: string) {
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route element={<Configuration />}>
              <Route element={<PublicLayout />}>
                <Route path={login} element={<Consumer />} />
              </Route>
              <Route element={<SessionGuard />}>
                <Route path={dashboard} element={<Consumer />} />
              </Route>
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  }
  const page = mount(login);
  expect(await screen.findByRole("alert")).toHaveTextContent(copy.setup);
  expect(seen).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole("button", { name: copy.retry }));
  await screen.findByText("Ready");
  expect(fetch).toHaveBeenCalledTimes(2);
  page.unmount();
  mount(dashboard);
  await screen.findByText("Ready");
  expect(seen).toHaveBeenCalledTimes(2);
  expect(seen.mock.calls[1]?.[0]).toBe(seen.mock.calls[0]?.[0]);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(String(fetch.mock.calls[2]?.[0])).toBe(
    "https://api.example.com/api/v1/admin/session",
  );
});
