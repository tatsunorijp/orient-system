import { StrictMode, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createApiClient, isRecord } from "../../shared/api/client";
import { ApiClientContext } from "../../shared/api/context";
import {
  capturePrivateScope,
  privateQuery,
  sessionKey,
  signIn,
  signOut,
  useSession,
  useSessionSync,
} from "../auth";
import { useBlockingOperation } from "./index";
import { retryWindowMs } from "./retryWindow";

const api = createApiClient({ apiBaseUrl: "https://api.example.com" });
const id = "38438c9b-8896-4dfb-8bfa-d591e444da27";
const path = "/api/v1/admin/categories" as const;
const credentials = { email: "example@example.org", password: "test-only" };
const user = {
  id,
  email: credentials.email,
  name: "Example",
  role: "admin",
  isActive: true,
  lastLoginAt: null,
  createdAt: "2025-01-01T00:00:00Z",
  updatedAt: "2025-01-01T00:00:00Z",
};
const success = () => Response.json({ count: 3 }, { status: 201 });
const failure = (status: number, code: string, headers?: HeadersInit) =>
  Response.json(
    { error: { code, requestId: id, message: "sensitive error" } },
    { status, headers },
  );
const decode = (body: unknown) =>
  isRecord(body) && typeof body.count === "number" ? body.count : undefined;

function deferred<T = Response>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}

function setup(lifetime = 2 * 86400000) {
  vi.useFakeTimers();
  const session = {
    user,
    expiresAt: new Date(Date.now() + lifetime).toISOString(),
  };
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  client.setQueryData(sessionKey, { status: "verified", session });
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  const commit = vi.fn<(result: number) => undefined>();
  const action = {
    method: "POST" as const,
    path,
    decode,
    json: { name: "private draft" },
    commit,
    timeoutMs: 100,
  };
  const providers = { client, api };
  const wrapper = ({ children }: { children: ReactNode }) => (
    <StrictMode>
      <QueryClientProvider client={providers.client}>
        <ApiClientContext value={providers.api}>{children}</ApiClientContext>
      </QueryClientProvider>
    </StrictMode>
  );
  const hook = renderHook(useBlockingOperation, { wrapper });
  const submit = () => hook.result.current.submit(action);
  const retry = () => hook.result.current.retry();
  return {
    ...hook,
    wrapper,
    providers,
    client,
    session,
    fetch,
    submit,
    retry,
    commit,
    action,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("Strict Mode keeps one gate and frozen snapshots across renders until session retirement", async () => {
  const { result, rerender, submit, fetch, client } = setup();
  const originalSubmit = result.current.submit;
  function checkRender() {
    const snapshot = result.current.state;
    expect(Object.isFrozen(snapshot)).toBe(true);
    rerender();
    expect(result.current.state).toBe(snapshot);
    expect(result.current.submit).toBe(originalSubmit);
  }
  checkRender();
  expect(fetch).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
  const pending = deferred();
  fetch.mockReturnValueOnce(pending.promise);
  act(() => {
    expect(submit()).toBe(true);
  });
  checkRender();
  expect(submit()).toBe(false);
  await act(async () => pending.resolve(failure(503, "SERVICE_UNAVAILABLE")));
  const recovery = result.current;
  expect(recovery.state.phase).toBe("recovery");
  checkRender();
  act(recovery.cancel);
  const review = result.current;
  expect(review.state.phase).toBe("needsReconciliation");
  checkRender();
  expect(submit()).toBe(false);
  expect(fetch).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(1);
  fetch.mockResolvedValueOnce(Response.json({ success: true }));
  await act(() => signOut(client, api, new AbortController().signal));
  expect(result.current.state.phase).toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
  expect(recovery.retry()).toBe(false);
  act(review.resolveReconciliation);
  expect(submit()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("synchronously admits once, never queues and gives the next identical action a new key", async () => {
  const { result, fetch, submit, retry, commit, client, action, rerender } =
    setup();
  const random = vi.spyOn(crypto, "randomUUID");
  const one = deferred();
  fetch.mockReturnValueOnce(one.promise).mockResolvedValueOnce(success());
  expect(fetch).not.toHaveBeenCalled();
  act(() => {
    expect(submit()).toBe(true);
    expect(submit()).toBe(false);
    expect(retry()).toBe(false);
    result.current.cancel();
  });
  expect(result.current.state.phase).toBe("pending");
  rerender();
  expect(random).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
  await act(async () => one.resolve(success()));
  expect(commit).toHaveBeenCalledExactlyOnceWith(3);
  expect(result.current.state).toEqual({
    phase: "succeeded",
    commitFailed: false,
  });
  await act(async () => {
    expect(submit()).toBe(true);
  });
  expect(random).toHaveBeenCalledTimes(2);
  expect(commit).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[0]?.[1]?.headers).not.toEqual(
    fetch.mock.calls[1]?.[1]?.headers,
  );
  expect(client.getMutationCache().getAll()).toHaveLength(0);
  expect(
    client
      .getQueryCache()
      .getAll()
      .map((query) => query.queryKey),
  ).toEqual([sessionKey]);
  expect(JSON.stringify(result.current.state)).not.toContain(action.json.name);
});

test("reserves admission before caller-controlled JSON serialization", async () => {
  const { action, result, submit, fetch, commit } = setup();
  const random = vi.spyOn(crypto, "randomUUID");
  const reenter = vi.fn(submit);
  function toJSON() {
    reenter();
    return action.json;
  }
  fetch.mockResolvedValueOnce(success());
  await act(async () => {
    expect(result.current.submit({ ...action, json: { toJSON } })).toBe(true);
  });
  expect(reenter).toHaveReturnedWith(false);
  expect(reenter).toHaveBeenCalledBefore(random);
  expect(random).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
  expect(commit).toHaveBeenCalledExactlyOnceWith(3);
});

test("timeouts during fetch and body read, 503 and network loss retain one immutable write until explicit retry", async () => {
  const { action, result, fetch, submit, retry, commit, rerender } = setup();
  const late = deferred();
  const body = success();
  const read = deferred<{ count: number }>();
  vi.spyOn(body, "json").mockReturnValue(read.promise);
  const last = deferred();
  fetch
    .mockReturnValueOnce(late.promise)
    .mockResolvedValueOnce(body)
    .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
    .mockRejectedValueOnce(new TypeError("offline"))
    .mockReturnValueOnce(last.promise);
  act(() => {
    submit();
  });
  action.json.name = "changed";
  action.timeoutMs = 1;
  action.decode = () => 0;
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(result.current.state).toMatchObject({
    phase: "recovery",
    reason: "timeout",
    canRetry: true,
  });
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  act(() => {
    expect(submit()).toBe(false);
    window.dispatchEvent(new Event("focus"));
    window.dispatchEvent(new Event("online"));
  });
  rerender();
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(fetch).toHaveBeenCalledOnce();
  act(() => {
    expect(retry()).toBe(true);
    expect(retry()).toBe(false);
  });
  await act(() => vi.advanceTimersByTimeAsync(99));
  expect(body.json).toHaveBeenCalledOnce();
  expect(result.current.state.phase).toBe("pending");
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(result.current.state).toMatchObject({
    phase: "recovery",
    reason: "timeout",
  });
  for (let i = 0; i < 2; i++) {
    await act(async () => {
      expect(retry()).toBe(true);
    });
    expect(result.current.state).toMatchObject({
      phase: "recovery",
      reason: "uncertain",
    });
  }
  act(() => {
    expect(retry()).toBe(true);
  });
  await act(async () => {
    late.resolve(failure(401, "SESSION_EXPIRED"));
    read.resolve({ count: 99 });
  });
  expect(result.current.state.phase).toBe("pending");
  expect(submit()).toBe(false);
  expect(commit).not.toHaveBeenCalled();
  await act(async () => last.resolve(success()));
  expect(commit).toHaveBeenCalledExactlyOnceWith(3);
  expect(fetch).toHaveBeenCalledTimes(5);
  const sent = fetch.mock.calls.map(([url, init]) => [
    String(url),
    init?.method,
    init?.body,
    init?.headers,
  ]);
  expect(sent[0]?.[2]).toBe('{"name":"private draft"}');
  expect(
    sent.every((entry) => JSON.stringify(entry) === JSON.stringify(sent[0])),
  ).toBe(true);
  expect(new Set(fetch.mock.calls.map(([, init]) => init?.signal)).size).toBe(
    5,
  );
});

test("local preparation failure never dispatches or leaves the workflow locked", async () => {
  const { result, fetch, submit, retry, action } = setup();
  const random = vi.spyOn(crypto, "randomUUID");
  Object.assign(action.json, { nested: action.json });
  act(() => {
    submit();
  });
  expect(result.current.state.phase).toBe("localFailure");
  expect(retry()).toBe(false);
  const first = result.current;
  act(() => {
    expect(submit()).toBe(true);
  });
  const second = result.current;
  act(first.cancel);
  expect(result.current.state).toBe(second.state);
  expect(second.state.phase).toBe("localFailure");
  expect(vi.getTimerCount()).toBe(0);
  act(second.cancel);
  expect(result.current.state.phase).toBe("ready");
  expect(random).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
  action.json = { name: "corrected" };
  fetch.mockResolvedValueOnce(success());
  await act(async () => {
    expect(submit()).toBe(true);
    second.cancel();
  });
  expect(result.current.state.phase).toBe("succeeded");
  expect(random).toHaveBeenCalledOnce();
  expect(fetch).toHaveBeenCalledOnce();
});

test.each(["localFailure", "rejected", "succeeded"])(
  "%s releases the session listener and all timers before dismissal or unmount",
  async (phase) => {
    const { result, fetch, client, action } = setup();
    const { signal } = capturePrivateScope(client);
    const add = vi.spyOn(signal, "addEventListener");
    const remove = vi.spyOn(signal, "removeEventListener");
    const random = vi.spyOn(crypto, "randomUUID");
    const invalidItem = {
      ...action,
      method: "PATCH",
      path: `${path}/83564a83-2403-9169-9ee6-a64a55384269`,
      json: { ...action.json, expectedVersion: 1 },
    } as const;
    if (phase !== "localFailure")
      fetch.mockResolvedValueOnce(
        phase === "rejected" ? failure(422, "VALIDATION_ERROR") : success(),
      );
    await act(async () => {
      const write = phase === "localFailure" ? invalidItem : action;
      expect(result.current.submit(write)).toBe(true);
    });
    expect(result.current.state.phase).toBe(phase);
    if (phase === "localFailure") {
      expect(fetch).not.toHaveBeenCalled();
      expect(random).not.toHaveBeenCalled();
    }
    expect(add).toHaveBeenCalledExactlyOnceWith("abort", expect.any(Function));
    expect(remove).toHaveBeenCalledExactlyOnceWith(
      "abort",
      add.mock.calls[0]?.[1],
    );
    expect(vi.getTimerCount()).toBe(0);
  },
);

test("only a closed matching application rejection is definitive, with no raw error in state", async () => {
  const { result, fetch, submit, retry } = setup();
  const error = { code: "VALIDATION_ERROR", requestId: id, message: "private" };
  fetch
    .mockResolvedValueOnce(failure(422, error.code))
    .mockResolvedValueOnce(
      Response.json({ error: { ...error, extra: true } }, { status: 422 }),
    )
    .mockResolvedValueOnce(
      Response.json(
        { error: { ...error, requestId: "wrong" } },
        { status: 422 },
      ),
    )
    .mockResolvedValueOnce(
      Response.json(
        { error },
        { status: 422, headers: { "X-Request-Id": "other" } },
      ),
    )
    .mockResolvedValueOnce(Response.json(error, { status: 422 }))
    .mockResolvedValueOnce(failure(422, "VALIDATION_ERROR"));
  await act(async () => {
    submit();
  });
  expect(result.current.state).toEqual({
    phase: "rejected",
    status: 422,
    code: error.code,
    requestId: id,
  });
  expect(retry()).toBe(false);
  await act(async () => {
    submit();
  });
  for (let i = 0; i < 4; i++) {
    expect(result.current.state.phase).toBe("recovery");
    await act(async () => {
      expect(retry()).toBe(true);
    });
  }
  expect(result.current.state).toMatchObject({
    phase: "needsReconciliation",
    reason: "VALIDATION_ERROR",
  });
  expect(retry()).toBe(false);
  expect(submit()).toBe(false);
});

test.each(["cancel", "key conflict", "later rejection"])(
  "%s requires explicit reconciliation before another submission",
  async (reason) => {
    const { result, fetch, submit, retry, client } = setup();
    const random = vi.spyOn(crypto, "randomUUID");
    fetch.mockResolvedValueOnce(
      reason === "key conflict"
        ? failure(409, "IDEMPOTENCY_CONFLICT")
        : failure(503, "SERVICE_UNAVAILABLE"),
    );
    await act(async () => {
      submit();
    });
    if (reason === "later rejection") {
      fetch.mockResolvedValueOnce(failure(403, "FORBIDDEN"));
      await act(async () => {
        retry();
      });
    }
    act(() => result.current.cancel());
    expect(result.current.state).toMatchObject({
      phase: "needsReconciliation",
      showAlert: false,
    });
    expect(retry()).toBe(false);
    const read = privateQuery(client, ["check"], async () => null);
    await client.fetchQuery(read);
    expect(submit()).toBe(false);
    expect(random).toHaveBeenCalledOnce();
    act(() => result.current.resolveReconciliation());
    expect(result.current.state.phase).toBe("ready");
    fetch.mockResolvedValueOnce(success());
    await act(async () => {
      expect(submit()).toBe(true);
    });
    expect(random).toHaveBeenCalledTimes(2);
  },
);

test("cooldown is enforced on admission and retry never renews the deadline", async () => {
  const { result, fetch, submit, retry } = setup();
  fetch
    .mockResolvedValueOnce(
      failure(503, "SERVICE_UNAVAILABLE", { "Retry-After": "3" }),
    )
    .mockRejectedValueOnce(new TypeError());
  await act(async () => {
    submit();
  });
  await act(() => vi.advanceTimersByTimeAsync(2999));
  act(() => {
    expect(retry()).toBe(false);
  });
  expect(result.current.state).toMatchObject({
    phase: "recovery",
    canRetry: false,
  });
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(result.current.state).toMatchObject({
    phase: "recovery",
    canRetry: true,
  });
  expect(fetch).toHaveBeenCalledOnce();
  await act(async () => {
    expect(retry()).toBe(true);
  });
  await act(() => vi.advanceTimersByTimeAsync(retryWindowMs - 3000));
  expect(result.current.state).toMatchObject({
    phase: "needsReconciliation",
    reason: "expired",
  });
  expect(retry()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test.each([-1, retryWindowMs])(
  "refuses a retry after a clock jump of %s even before timers run",
  async (jump) => {
    const { result, fetch, submit, retry } = setup();
    fetch.mockRejectedValueOnce(new Error());
    await act(async () => {
      submit();
    });
    vi.setSystemTime(Date.now() + jump);
    act(() => {
      expect(retry()).toBe(false);
    });
    expect(result.current.state.phase).toBe("needsReconciliation");
    expect(fetch).toHaveBeenCalledOnce();
  },
);

test.each(["malformed", "missing", "status", "read", "abort"])(
  "a %s response after possible dispatch is uncertain",
  async (kind) => {
    const { result, fetch, submit, commit } = setup();
    const response = success();
    if (kind === "read")
      vi.spyOn(response, "json").mockRejectedValue(new Error("broken"));
    if (kind === "abort")
      fetch.mockRejectedValueOnce(new DOMException("lost", "AbortError"));
    else
      fetch.mockResolvedValueOnce(
        kind === "malformed"
          ? Response.json({}, { status: 201 })
          : kind === "missing"
            ? new Response(null, { status: 201 })
            : kind === "status"
              ? Response.json({ count: 3 })
              : response,
      );
    await act(async () => {
      submit();
    });
    expect(result.current.state.phase).toBe("recovery");
    expect(commit).not.toHaveBeenCalled();
  },
);

test("a throwing synchronous consumer cannot turn confirmed success into another write", async () => {
  const { result, fetch, submit, retry, commit } = setup();
  fetch.mockResolvedValueOnce(success());
  commit.mockImplementationOnce(() => {
    throw new Error("local UI");
  });
  await act(async () => {
    submit();
  });
  expect(result.current.state).toEqual({
    phase: "succeeded",
    commitFailed: true,
  });
  expect(retry()).toBe(false);
  expect(submit()).toBe(false);
  expect(fetch).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(1);
  act(result.current.resolveReconciliation);
  expect(result.current.state.phase).toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
});

test("unverified, expired and cookie-writing sessions cannot prepare or send a write", async () => {
  const { fetch, submit, client, session } = setup();
  const random = vi.spyOn(crypto, "randomUUID");
  for (const lookup of [
    { status: "denied", expired: true },
    { status: "unverified" },
    {
      status: "verified",
      session: { ...session, expiresAt: new Date().toISOString() },
    },
  ]) {
    client.setQueryData(sessionKey, lookup);
    expect(submit()).toBe(false);
  }
  client.setQueryData(sessionKey, { status: "verified", session });
  const login = deferred();
  fetch.mockReturnValueOnce(login.promise);
  const pending = signIn(
    client,
    api,
    credentials,
    new AbortController().signal,
  );
  expect(submit()).toBe(false);
  expect(random).not.toHaveBeenCalled();
  expect(fetch).toHaveBeenCalledOnce();
  login.resolve(Response.json({ data: session, redirect: false }));
  await pending;
});

for (const phase of ["pending", "recovery"]) {
  test.each([
    "logout",
    "same login",
    "identity",
    "role",
    "expiry",
    "tab",
    "deadline",
  ])(
    "%s retires a " +
      phase +
      " workflow, including its original retry and feedback",
    async (event) => {
      const { fetch, submit, retry, client, result, session, commit, wrapper } =
        setup();
      const late = deferred();
      if (phase === "pending") fetch.mockReturnValueOnce(late.promise);
      else fetch.mockRejectedValueOnce(new TypeError());
      await act(async () => {
        submit();
      });
      expect(result.current.state.phase).toBe(phase);
      const signal = fetch.mock.calls[0]?.[1]?.signal;
      const controller = new AbortController();
      if (event === "logout") {
        fetch.mockResolvedValueOnce(Response.json({ success: true }));
        await act(() => signOut(client, api, controller.signal));
      } else if (event === "same login") {
        fetch.mockResolvedValueOnce(
          Response.json({ data: session, redirect: false }),
        );
        await act(() => signIn(client, api, credentials, controller.signal));
      } else if (event === "deadline") {
        if (phase === "pending") {
          // The absolute deadline can pass while a browser is suspended.
          vi.setSystemTime(Date.parse(session.expiresAt));
          await act(async () => late.resolve(success()));
        } else {
          await act(() => vi.advanceTimersByTimeAsync(2 * 86400000));
        }
      } else if (event === "tab") {
        let receive: ((event: { data: string }) => void) | undefined;
        vi.stubGlobal(
          "BroadcastChannel",
          class {
            set onmessage(listener: typeof receive) {
              receive = listener;
            }
            close() {}
          },
        );
        const tabs = renderHook(() => useSessionSync(client), { wrapper });
        act(() => receive?.({ data: "recheck" }));
        expect(client.getQueryData(sessionKey)).toEqual({
          status: "unverified",
        });
        tabs.unmount();
      } else {
        const changed = {
          ...session,
          user: {
            ...user,
            ...(event === "role"
              ? { role: "user" }
              : event === "identity"
                ? { id: "f13ae0ba-fd19-498f-ba03-c0251acdfc15" }
                : {}),
          },
          expiresAt:
            event === "expiry"
              ? new Date(Date.now() + 90000).toISOString()
              : session.expiresAt,
        };
        fetch.mockResolvedValueOnce(Response.json({ data: changed }));
        const observer = renderHook(useSession, { wrapper });
        await act(() => vi.advanceTimersByTimeAsync(1));
        expect(client.getQueryData(sessionKey)).toMatchObject({
          session: changed,
        });
        observer.unmount();
      }
      if (phase === "pending" && event !== "deadline")
        expect(signal?.aborted).toBe(true);
      expect(result.current.state.phase).toBe("ready");
      expect(retry()).toBe(false);
      await act(async () => late.resolve(success()));
      expect(commit).not.toHaveBeenCalled();
      expect(result.current.state.phase).toBe("ready");
    },
  );
}

test("a current application denial retires the generation while a malformed 401 does not", async () => {
  const { fetch, submit, client, result, retry } = setup();
  fetch
    .mockResolvedValueOnce(
      Response.json(
        { error: { code: "SESSION_EXPIRED", message: "expired" } },
        { status: 401 },
      ),
    )
    .mockResolvedValueOnce(failure(401, "SESSION_EXPIRED"));
  await act(async () => {
    submit();
  });
  expect(result.current.state.phase).toBe("recovery");
  expect(client.getQueryData(sessionKey)).toMatchObject({ status: "verified" });
  await act(async () => {
    retry();
  });
  expect(client.getQueryData(sessionKey)).toEqual({
    status: "denied",
    expired: true,
  });
  expect(result.current.state.phase).toBe("ready");
  expect(retry()).toBe(false);
});

test("the fixed session deadline aborts a pending wait even without a mounted guard", async () => {
  const { fetch, submit, result } = setup(50);
  fetch.mockReturnValueOnce(deferred().promise);
  act(() => {
    submit();
  });
  await act(() => vi.advanceTimersByTimeAsync(50));
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(result.current.state.phase).toBe("ready");
  expect(vi.getTimerCount()).toBe(0);
});

test("unmount discards the old owner without releasing a newer owner's lock or committing a stale denial", async () => {
  const { fetch, submit, commit, client, wrapper, unmount, action } = setup();
  const old = deferred();
  const current = deferred();
  fetch.mockReturnValueOnce(old.promise).mockReturnValueOnce(current.promise);
  act(() => {
    submit();
  });
  unmount();
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  expect(submit()).toBe(false);
  const next = renderHook(useBlockingOperation, { wrapper });
  act(() => {
    next.result.current.submit(action);
  });
  await act(async () => old.resolve(failure(401, "UNAUTHENTICATED")));
  expect(next.result.current.state.phase).toBe("pending");
  expect(next.result.current.submit(action)).toBe(false);
  expect(client.getQueryData(sessionKey)).toMatchObject({ status: "verified" });
  await act(async () => current.resolve(success()));
  expect(commit).toHaveBeenCalledExactlyOnceWith(3);
  next.unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("independent owners and installations isolate active work and cleanup", async () => {
  const { fetch, result, submit, commit, action, unmount, session } = setup();
  const other = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  other.setQueryData(sessionKey, { status: "verified", session });
  const replacement = createApiClient({
    apiBaseUrl: "https://other.example.org",
  });
  const second = renderHook(useBlockingOperation, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={other}>
        <ApiClientContext value={replacement}>{children}</ApiClientContext>
      </QueryClientProvider>
    ),
  });
  const late = deferred();
  fetch
    .mockReturnValueOnce(late.promise)
    .mockRejectedValueOnce(new Error("lost"));
  await act(async () => {
    submit();
    second.result.current.submit(action);
  });
  expect(String(fetch.mock.calls[1]?.[0])).toBe(
    "https://other.example.org" + path,
  );
  expect(second.result.current.state.phase).toBe("recovery");
  const previous = second.result.current;
  second.unmount();
  expect(previous.retry()).toBe(false);
  expect(result.current.state.phase).toBe("pending");
  await act(async () => late.resolve(success()));
  expect(commit).toHaveBeenCalledOnce();
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});

test("late controls cannot cancel, replay or clear another logical action", async () => {
  const { result, fetch, submit } = setup();
  fetch.mockRejectedValue(new Error("offline"));
  await act(async () => {
    submit();
  });
  const first = result.current;
  act(first.cancel);
  const review = result.current;
  act(review.resolveReconciliation);
  await act(async () => {
    submit();
  });
  expect(first.retry()).toBe(false);
  act(first.cancel);
  expect(result.current.state.phase).toBe("recovery");
  act(result.current.cancel);
  act(review.resolveReconciliation);
  expect(result.current.state.phase).toBe("needsReconciliation");
  expect(submit()).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("a failed read after a confirmed DELETE never schedules another write or changes success", async () => {
  const { result, client, fetch, retry } = setup();
  const read = privateQuery<string>(client, ["example"], async () => {
    throw new Error("read failed");
  });
  client.setQueryData(read.queryKey, "old");
  const failed = vi.fn();
  fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await act(async () => {
    result.current.submit({
      method: "DELETE",
      path: `${path}/${id}`,
      query: { expectedVersion: 1 },
      decode: "empty",
      commit: () => {
        void client.fetchQuery(read).catch(failed);
      },
    });
  });
  expect(failed).toHaveBeenCalledOnce();
  expect(result.current.state).toEqual({
    phase: "succeeded",
    commitFailed: false,
  });
  expect(retry()).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  expect(fetch).toHaveBeenCalledOnce();
});

test.each(["API client", "QueryClient"])(
  "replacing only the %s retires the old owner and isolates the new workflow",
  async (dependency) => {
    const {
      providers,
      session,
      result,
      fetch,
      submit,
      action,
      commit,
      rerender,
    } = setup();
    const late = deferred();
    fetch
      .mockRejectedValueOnce(new Error("offline"))
      .mockReturnValueOnce(late.promise);
    await act(async () => {
      expect(submit()).toBe(true);
    });
    const previous = result.current;
    act(() => {
      expect(previous.retry()).toBe(true);
    });
    if (dependency === "API client") {
      providers.api = createApiClient({
        apiBaseUrl: "https://next.example.org",
      });
    } else {
      providers.client = new QueryClient({
        defaultOptions: { queries: { gcTime: Infinity } },
      });
      providers.client.setQueryData(sessionKey, {
        status: "verified",
        session,
      });
    }
    rerender();
    expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    expect(previous.submit(action)).toBe(false);
    expect(result.current.state.phase).toBe("ready");
    await act(async () => late.resolve(success()));
    expect(commit).not.toHaveBeenCalled();
    expect(result.current.state.phase).toBe("ready");
    expect(vi.getTimerCount()).toBe(0);

    fetch.mockRejectedValueOnce(new Error("offline"));
    await act(async () => {
      expect(submit()).toBe(true);
    });
    const origin =
      dependency === "API client"
        ? "https://next.example.org"
        : "https://api.example.com";
    expect(String(fetch.mock.calls[2]?.[0])).toBe(origin + path);
    expect(previous.retry()).toBe(false);
    act(previous.cancel);
    expect(result.current.state.phase).toBe("recovery");
    act(result.current.cancel);
    act(previous.resolveReconciliation);
    expect(result.current.state.phase).toBe("needsReconciliation");
    expect(submit()).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(3);
  },
);

test("a stalled 503 body keeps the response ID and Retry-After without trusting the unread document", async () => {
  const { fetch, submit, retry, result } = setup();
  const response = failure(503, "SERVICE_UNAVAILABLE", {
    "Retry-After": "2",
    "X-Request-Id": id,
  });
  vi.spyOn(response, "json").mockReturnValue(new Promise(() => {}));
  fetch.mockResolvedValueOnce(response);
  act(() => {
    submit();
  });
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(result.current.state).toEqual({
    phase: "recovery",
    reason: "timeout",
    requestId: id,
    status: 503,
    canRetry: false,
  });
  act(() => {
    expect(retry()).toBe(false);
  });
  await act(() => vi.advanceTimersByTimeAsync(2000));
  expect(result.current.state).toMatchObject({
    phase: "recovery",
    canRetry: true,
  });
  expect(fetch).toHaveBeenCalledOnce();
});
