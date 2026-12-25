import { StrictMode, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createApiClient } from "../../../shared/api/client";
import { ApiClientContext } from "../../../shared/api/context";
import { sessionKey, signIn, useSession } from "./useSession";

const apiBaseUrl = "https://api.example.com";
const request = createApiClient({ apiBaseUrl });
const input = { email: "new@example.com", password: "test-only-secret" };
const session = {
  user: {
    id: "38438c9b-8896-4dfb-8bfa-d591e444da27",
    name: "New",
    email: input.email,
    role: "user",
    isActive: true,
    lastLoginAt: null,
    createdAt: "2024-01-01T00:00:00Z",
    updatedAt: "2024-01-01T00:00:00Z",
  },
  expiresAt: new Date(Date.now() + 3600000).toISOString(),
};
const privateKey = ["private", "orders"];
const success = () => Response.json({ redirect: false, data: session });

function setup() {
  const client = new QueryClient();
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const login = () =>
    signIn(client, request, input, new AbortController().signal);
  const mount = () =>
    renderHook(useSession, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <StrictMode>
          <QueryClientProvider client={client}>
            <ApiClientContext value={request}>{children}</ApiClientContext>
          </QueryClientProvider>
        </StrictMode>
      ),
    });
  return { client, fetch, login, mount };
}
afterEach(() => {
  vi.unstubAllGlobals();
});

test("uses POST once for the first protected entry and restores via GET on re-entry", async () => {
  const { client, fetch, login, mount } = setup();
  fetch.mockResolvedValueOnce(success());
  await login();
  const first = mount();
  await waitFor(() => expect(first.result.current.status).toBe("verified"));
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledWith(
    new URL("/api/auth/sign-in/email", apiBaseUrl),
    expect.objectContaining({
      method: "POST",
      credentials: "include",
      body: JSON.stringify(input),
    }),
  );
  expect(JSON.stringify(client.getQueryData(sessionKey))).not.toContain(
    input.password,
  );
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  first.unmount();
  fetch.mockImplementation(async () => Response.json({ data: session }));
  const second = mount();
  await waitFor(() => expect(second.result.current.status).toBe("verified"));
  expect(fetch).toHaveBeenLastCalledWith(
    new URL("/api/v1/admin/session", apiBaseUrl),
    expect.objectContaining({ method: "GET" }),
  );
});

test.each([
  { role: "owner", id: session.user.id },
  { role: "user", id: "acf99c9e-e091-49ce-8ecf-10d5b419e1fa" },
])(
  "supersedes an outstanding lookup and clears private data after a change to $id/$role",
  async (previous) => {
    const { client, fetch, login, mount } = setup();
    const old = { ...session, user: { ...session.user, ...previous } };
    client.setQueryData(sessionKey, { status: "verified", session: old });
    client.setQueryData(privateKey, "old");
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    fetch.mockImplementation(async (_, init) =>
      init?.method === "POST" ? success() : pending,
    );
    const observer = mount();
    await waitFor(() =>
      expect(client.isFetching({ queryKey: sessionKey })).toBe(1),
    );
    await act(login);
    expect(
      fetch.mock.calls
        .filter(([, init]) => init?.method === "GET")
        .every(([, init]) => init?.signal?.aborted),
    ).toBe(true);
    expect(client.getQueryData(privateKey)).toBeUndefined();
    client.setQueryData(privateKey, "new");
    await act(async () => resolve(Response.json({ data: old })));
    await waitFor(() =>
      expect(observer.result.current).toMatchObject({
        status: "verified",
        session,
      }),
    );
    expect(client.getQueryData(privateKey)).toBe("new");
  },
);

test("distinguishes denial from malformed success, which may have changed the cookie", async () => {
  const { client, fetch, login } = setup();
  const previous = { status: "verified", session };
  client.setQueryData(sessionKey, previous);
  client.setQueryData(privateKey, "previous");
  fetch
    .mockResolvedValueOnce(
      Response.json(
        { code: "INVALID_EMAIL_OR_PASSWORD", message: "Denied" },
        { status: 401 },
      ),
    )
    .mockResolvedValueOnce(Response.json({ redirect: true, data: session }));
  await expect(login()).rejects.toMatchObject({
    kind: "http",
    status: 401,
    format: "native",
  });
  expect(client.getQueryData(sessionKey)).toEqual(previous);
  await expect(login()).rejects.toMatchObject({ kind: "response" });
  expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
  expect(client.getQueryData(privateKey)).toBeUndefined();
});
