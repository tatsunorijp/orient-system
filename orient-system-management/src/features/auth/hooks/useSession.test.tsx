import { StrictMode, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { ApiError, createApiClient } from "../../../shared/api/client";
import { ApiClientContext } from "../../../shared/api/context";
import { privateQuery, runPrivateMutation } from "../privateOperations";
import {
  AuthBusyError,
  sessionKey,
  signIn,
  signOut,
  useSession,
} from "./useSession";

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
  vi.useRealTimers();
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

function holdResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test.each(["login", "logout"])(
  "excludes both kinds of POST during %s per app and releases the gate",
  async (operation) => {
    const { client, fetch, login } = setup();
    const logout = () => signOut(client, request, new AbortController().signal);
    const pending = holdResponse();
    fetch.mockReturnValueOnce(pending.promise);
    const change = operation === "login" ? login() : logout();
    await expect(login()).rejects.toBeInstanceOf(AuthBusyError);
    await expect(logout()).rejects.toBeInstanceOf(AuthBusyError);
    expect(fetch).toHaveBeenCalledOnce();
    fetch.mockResolvedValueOnce(success());
    await signIn(
      new QueryClient(),
      request,
      input,
      new AbortController().signal,
    );
    pending.resolve(
      operation === "login" ? success() : Response.json({ success: true }),
    );
    await change;
    fetch.mockResolvedValueOnce(success());
    await login();
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

test("cancellation before dispatch preserves identity, after dispatch evicts private work and ignores late success", async () => {
  const { client, fetch } = setup();
  const previous = { status: "verified", session };
  client.setQueryData(sessionKey, previous);
  const controller = new AbortController();
  controller.abort();
  await expect(
    signIn(client, request, input, controller.signal),
  ).rejects.toMatchObject({ kind: "cancelled" });
  expect(fetch).not.toHaveBeenCalled();
  expect(client.getQueryData(sessionKey)).toEqual(previous);
  const work = holdResponse();
  const abort = vi.fn();
  const privateRead = client.prefetchQuery({
    queryKey: privateKey,
    queryFn: ({ signal }) => {
      signal.addEventListener("abort", abort);
      return work.promise;
    },
  });
  const pending = holdResponse();
  fetch.mockReturnValueOnce(pending.promise);
  const form = new AbortController();
  const operation = signIn(client, request, input, form.signal);
  form.abort();
  await expect(operation).rejects.toMatchObject({ kind: "cancelled" });
  expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
  expect(abort).toHaveBeenCalledOnce();
  fetch.mockResolvedValueOnce(Response.json({ success: true }));
  await signOut(client, request, new AbortController().signal);
  pending.resolve(success());
  work.resolve(success());
  await privateRead;
  expect(client.getQueryData(sessionKey)).toEqual({
    status: "denied",
    expired: false,
  });
  expect(client.getQueryState(privateKey)).toBeUndefined();
});

test("timeout with an ignored abort cannot restore the old session", async () => {
  vi.useFakeTimers();
  const { client, fetch, login } = setup();
  client.setQueryData(sessionKey, { status: "verified", session });
  client.setQueryData(privateKey, "cached");
  const late = holdResponse();
  fetch.mockReturnValueOnce(late.promise);
  const failure = expect(login()).rejects.toMatchObject({ kind: "timeout" });
  await vi.advanceTimersByTimeAsync(15000);
  await failure;
  expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
  expect(client.getQueryData(privateKey)).toBeUndefined();
  late.resolve(success());
  await vi.advanceTimersByTimeAsync(1);
  expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
});

test.each(["network", "503", "unknown denial"])(
  "withholds identity on %s and restores from an independent GET",
  async (reason) => {
    const { client, fetch, login, mount } = setup();
    client.setQueryData(sessionKey, { status: "verified", session });
    client.setQueryData(privateKey, "cached");
    if (reason === "network") fetch.mockRejectedValueOnce(new TypeError());
    else
      fetch.mockResolvedValueOnce(
        Response.json({}, { status: reason === "503" ? 503 : 401 }),
      );
    await expect(login()).rejects.toThrow();
    expect(client.getQueryData(sessionKey)).toEqual({ status: "unverified" });
    expect(client.getQueryData(privateKey)).toBeUndefined();
    fetch.mockImplementation(async () => Response.json({ data: session }));
    const observer = mount();
    await waitFor(() =>
      expect(observer.result.current).toMatchObject({
        status: "verified",
        session,
      }),
    );
    expect(
      fetch.mock.calls.filter(([, init]) => init?.method === "POST"),
    ).toHaveLength(1);
  },
);

test("blocks reads during sign-out and cancels obsolete reconciliation before a new POST", async () => {
  const { client, fetch, login, mount } = setup();
  fetch.mockImplementation(async () => Response.json({ data: session }));
  const observer = mount();
  await waitFor(() => expect(observer.result.current.status).toBe("verified"));
  const pending = holdResponse();
  const check = holdResponse();
  fetch
    .mockClear()
    .mockReturnValueOnce(pending.promise)
    .mockReturnValueOnce(check.promise);
  const signal = new AbortController();
  const operation = signOut(client, request, signal.signal);
  void client.refetchQueries({ queryKey: sessionKey });
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    method: "POST",
    body: undefined,
    headers: undefined,
  });
  signal.abort();
  await expect(operation).rejects.toMatchObject({ kind: "cancelled" });
  await waitFor(() => expect(observer.result.current.status).toBe("pending"));
  const read = fetch.mock.calls[1]?.[1];
  expect(read?.method).toBe("GET");
  expect(read?.signal?.aborted).toBe(false);
  fetch.mockResolvedValueOnce(success());
  await act(login);
  expect(read?.signal?.aborted).toBe(true);
  check.resolve(Response.json({}, { status: 401 }));
  pending.resolve(Response.json({ success: true }));
  await waitFor(() =>
    expect(observer.result.current).toMatchObject({
      status: "verified",
      session,
    }),
  );
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("same-user logout and login isolate late reads, mutation commits and denials even with identical deadlines", async () => {
  const { client, fetch, login } = setup();
  fetch.mockResolvedValueOnce(success());
  await login();
  const old = holdResponse();
  const commit = vi.fn();
  const read = privateQuery(
    client,
    ["example", { page: 1 }],
    async () => (await old.promise).status,
  );
  const pending = client.prefetchQuery(read);
  const signals: AbortSignal[] = [];
  const write = runPrivateMutation(
    client,
    (signal) => {
      signals.push(signal);
      return old.promise;
    },
    commit,
  );
  const late = runPrivateMutation(
    client,
    async () => {
      await old.promise;
      throw new ApiError(
        "http",
        401,
        "SESSION_EXPIRED",
        undefined,
        undefined,
        "application",
      );
    },
    commit,
  );
  const out = holdResponse();
  fetch.mockReturnValueOnce(out.promise);
  const logout = signOut(client, request, new AbortController().signal);
  expect(signals[0]?.aborted).toBe(true);
  expect(client.getQueryState(read.queryKey)).toBeUndefined();
  const send = vi.fn();
  await expect(runPrivateMutation(client, send, commit)).rejects.toMatchObject({
    kind: "cancelled",
  });
  expect(send).not.toHaveBeenCalled();
  out.resolve(Response.json({ success: true }));
  await logout;
  fetch.mockResolvedValueOnce(success());
  await login();
  const current = privateQuery(client, ["example", { page: 1 }], async () => 2);
  expect(current.queryKey).not.toEqual(read.queryKey);
  await client.fetchQuery(current);
  old.resolve(success());
  await pending;
  await expect(write).rejects.toMatchObject({ kind: "cancelled" });
  await expect(late).rejects.toMatchObject({ status: 401 });
  expect(commit).not.toHaveBeenCalled();
  expect(client.getQueryData(sessionKey)).toMatchObject({
    status: "verified",
    session,
  });
  expect(client.getQueryData(current.queryKey)).toBe(2);
  expect(client.getQueryState(read.queryKey)).toBeUndefined();
  expect(client.getMutationCache().getAll()).toHaveLength(0);
});

test("only commits a private write while the role and session are current", async () => {
  const { client, fetch, login, mount } = setup();
  fetch.mockResolvedValueOnce(success());
  await login();
  const observer = mount();
  await waitFor(() => expect(observer.result.current.status).toBe("verified"));
  const commit = vi.fn();
  await runPrivateMutation(client, async () => "current", commit);
  expect(commit).toHaveBeenCalledExactlyOnceWith("current");
  const pending = holdResponse();
  const operation = runPrivateMutation(client, () => pending.promise, commit);
  fetch.mockResolvedValueOnce(
    Response.json({
      data: { ...session, user: { ...session.user, role: "admin" } },
    }),
  );
  await act(async () => {
    await client.refetchQueries({ queryKey: sessionKey });
  });
  pending.resolve(success());
  await expect(operation).rejects.toMatchObject({ kind: "cancelled" });
  expect(commit).toHaveBeenCalledOnce();
});

test.each([
  [403, { error: { code: "FORBIDDEN", message: "Denied" } }],
  [401, { code: "INVALID_EMAIL_OR_PASSWORD", message: "Denied" }],
  [401, { error: { code: "SESSION_EXPIRED", message: "Denied" } }],
  [
    401,
    { error: { code: "UNAUTHENTICATED", message: "Denied", requestId: "bad" } },
  ],
  [
    401,
    { error: { code: "OTHER", message: "Denied", requestId: session.user.id } },
  ],
  [
    401,
    {
      error: {
        code: "SESSION_EXPIRED",
        message: "Denied",
        requestId: session.user.id,
        extra: true,
      },
    },
  ],
  [401, { code: "UNAUTHENTICATED", message: "Denied" }],
] as const)(
  "preserves identity and private data on unconfirmed %s %j",
  async (status, body) => {
    const { client, fetch, login } = setup();
    fetch
      .mockResolvedValueOnce(success())
      .mockResolvedValueOnce(Response.json(body, { status }));
    await login();
    client.setQueryData(privateKey, "current");
    await expect(
      client.fetchQuery(
        privateQuery(client, ["test"], (signal) =>
          request("/api/v1/admin/test", { method: "GET", signal }, () => true),
        ),
      ),
    ).rejects.toMatchObject({ status });
    expect(client.getQueryData(privateKey)).toBe("current");
    expect(client.getQueryData(sessionKey)).toMatchObject({
      status: "verified",
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  },
);
