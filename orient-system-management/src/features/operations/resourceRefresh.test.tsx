import { useEffect, useRef, useState } from "react";
import {
  CancelledError,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createApiClient, isRecord } from "../../shared/api/client";
import { ApiClientContext } from "../../shared/api/context";
import type { KeyedWrite } from "../../shared/api/keyed";
import { capturePrivateScope, privateQuery, sessionKey, signIn } from "../auth";
import { useBlockingOperation } from "./index";

const api = createApiClient({ apiBaseUrl: "https://api.example.com" });
const path = "/api/v1/admin/categories";
const id = "38438c9b-8896-4dfb-8bfa-d591e444da27";
const credentials = { email: "example@example.org", password: "test-only" };
const session = {
  user: {
    id,
    email: credentials.email,
    name: "Example",
    role: "admin",
    isActive: true,
    lastLoginAt: null,
    createdAt: "2025-01-01T00:00:00Z",
    updatedAt: "2025-01-01T00:00:00Z",
  },
  expiresAt: new Date(Date.now() + 86400000).toISOString(),
};

const count = (body: unknown) =>
  isRecord(body) && typeof body.count === "number" ? body.count : undefined;
const saved = (status = 201) =>
  status === 204
    ? new Response(null, { status })
    : Response.json({ count: 3 }, { status });
const snapshot = (count: number) => Response.json({ count });
const rejection = (status: number, code: string) =>
  Response.json(
    { error: { code, message: "Rejected", requestId: id } },
    { status },
  );

function deferred<T = Response>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

type Method = KeyedWrite<number>["method"];

function request(method: Method, name: string): KeyedWrite<number> {
  const item = `${path}/${id}` as const;
  switch (method) {
    case "POST":
      return { method, path, json: { name }, decode: count };
    case "PATCH":
      return {
        method,
        path: item,
        json: { name, expectedVersion: 1 },
        decode: count,
      };
    case "DELETE":
      return {
        method,
        path: item,
        query: { expectedVersion: 1 },
        decode: "empty",
      };
  }
}

// The unfiltered collection key also covers its page variants.
function collection(client: QueryClient, page?: number) {
  const key = ["example", "entries"];
  return privateQuery(client, page ? [...key, { page }] : key, (signal) =>
    api(path, { method: "GET", signal, query: { page } }, count),
  );
}

function prepareRefresh(
  client: QueryClient,
  queryKey: QueryKey,
  report: (error: unknown) => void,
) {
  let scope: ReturnType<typeof capturePrivateScope>;
  try {
    scope = capturePrivateScope(client);
  } catch {
    return;
  }
  async function refresh() {
    if (!scope.isCurrent()) return;
    await client.cancelQueries({ queryKey });
    if (!scope.isCurrent()) return;
    await client.invalidateQueries(
      { queryKey, refetchType: "active" },
      { throwOnError: true },
    );
  }
  return () => {
    void refresh().catch((error: unknown) => {
      if (scope.isCurrent() && !(error instanceof CancelledError))
        report(error);
    });
  };
}

// Only the workflow survives editor closure. Keep a scoped refresh action,
// never a draft or a copy of the query result, for non-success outcomes.
function Workflow({
  method,
  report,
}: {
  method: Method;
  report: (error: unknown) => void;
}) {
  const client = useQueryClient();
  const read = useQuery({ ...collection(client), staleTime: Infinity });
  const { state, submit, retry, cancel } = useBlockingOperation();
  const impact = useRef<(() => void) | undefined>(undefined);
  const [editing, setEditing] = useState(true);

  function save(name: string) {
    if (!name.trim()) return;
    const refresh = prepareRefresh(client, collection(client).queryKey, report);
    if (!refresh) return;
    const admitted = submit({
      ...request(method, name),
      commit: () => {
        refresh();
        setEditing(false);
      },
    });
    if (admitted) impact.current = refresh;
  }

  useEffect(() => {
    if (state.phase === "pending" || state.phase === "recovery") return;
    const refresh = impact.current;
    impact.current = undefined;
    if (
      state.phase === "needsReconciliation" ||
      (state.phase === "rejected" &&
        ["CATALOG_CONFLICT", "VERSION_CONFLICT", "NOT_FOUND"].includes(
          state.code,
        ))
    )
      refresh?.();
  }, [state]);

  return (
    <>
      <output>
        {state.phase === "succeeded" && state.commitFailed
          ? "Commit failed"
          : state.phase}
      </output>
      <p>Count {read.data}</p>
      {read.isFetching && <p>Refreshing</p>}
      {read.isRefetchError && (
        <button onClick={() => void read.refetch()}>Retry read</button>
      )}
      {editing ? (
        <form
          aria-label="Editor"
          onSubmit={(event) => {
            event.preventDefault();
            save(String(new FormData(event.currentTarget).get("name")));
          }}
        >
          <input name="name" aria-label="Draft" defaultValue="First" />
          <button disabled={state.phase === "needsReconciliation"}>Save</button>
          <button type="button" onClick={() => setEditing(false)}>
            Close
          </button>
        </form>
      ) : (
        <button onClick={() => setEditing(true)}>Open</button>
      )}
      {state.phase === "recovery" && (
        <>
          <button onClick={retry}>Retry write</button>
          <button onClick={cancel}>Cancel</button>
        </>
      )}
      {state.phase === "needsReconciliation" && state.showAlert && (
        <button onClick={cancel}>Dismiss</button>
      )}
    </>
  );
}

function verifiedClient() {
  const client = new QueryClient({
    defaultOptions: { queries: { gcTime: Infinity } },
  });
  client.setQueryData(sessionKey, { status: "verified", session });
  return client;
}

function setup({
  initial,
  method = "POST",
}: { initial?: Promise<Response>; method?: Method } = {}) {
  const client = verifiedClient();
  const { queryKey } = collection(client);
  const fetch = vi.fn<typeof globalThis.fetch>();
  vi.stubGlobal("fetch", fetch);
  if (initial) fetch.mockReturnValueOnce(initial);
  else client.setQueryData(queryKey, 2);
  const report = vi.fn();
  const view = render(
    <QueryClientProvider client={client}>
      <ApiClientContext value={api}>
        <Workflow method={method} report={report} />
      </ApiClientContext>
    </QueryClientProvider>,
  );
  const methods = () => fetch.mock.calls.map(([, init]) => init?.method);
  return { client, queryKey, fetch, methods, report, ...view };
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test.each([
  ["POST", 201, "creation"],
  ["PATCH", 200, "update"],
  ["DELETE", 204, "deletion"],
  ["POST", 201, "replay"],
] as const)(
  "CACHE-01: %s %i %s refreshes active data, marks inactive pages stale and preserves unrelated reads",
  async (method, status, outcome) => {
    const { client, fetch, methods } = setup({ method });
    const page = collection(client, 2);
    fetch.mockResolvedValueOnce(snapshot(5));
    await client.fetchQuery(page);
    const pending = deferred<number>();
    const other = privateQuery(
      client,
      ["example", "other"],
      () => pending.promise,
    );
    client.setQueryData(other.queryKey, 7);
    const unrelated = client.prefetchQuery(other);
    const before = client.getQueryState(other.queryKey);
    fetch.mockClear();
    if (outcome === "replay")
      fetch.mockRejectedValueOnce(new TypeError("lost"));
    fetch
      .mockResolvedValueOnce(saved(status))
      .mockResolvedValueOnce(snapshot(9));
    click("Save");
    if (outcome === "replay") {
      await screen.findByText("recovery");
      click("Retry write");
    }
    await screen.findByText("Count 9");
    expect(screen.getByText("succeeded")).toBeVisible();
    expect(
      new Headers(fetch.mock.calls[0]?.[1]?.headers).get("Idempotency-Key"),
    ).toBeTruthy();
    expect(methods()).toEqual(
      outcome === "replay" ? [method, method, "GET"] : [method, "GET"],
    );
    expect(client.getQueryState(other.queryKey)).toBe(before);
    pending.resolve(8);
    await unrelated;
    expect(client.getQueryData(other.queryKey)).toBe(8);
    expect(client.getQueryState(page.queryKey)).toMatchObject({
      data: 5,
      isInvalidated: true,
    });
    fetch.mockResolvedValueOnce(snapshot(10));
    expect(await client.fetchQuery({ ...page, staleTime: Infinity })).toBe(10);
  },
);

test("CACHE-02: retry keeps one request, cancellation refreshes once and an empty read leaves the reopened editor blocked", async () => {
  const { fetch, methods } = setup();
  fetch
    .mockRejectedValueOnce(new TypeError("lost"))
    .mockRejectedValueOnce(new TypeError("lost again"))
    .mockResolvedValueOnce(snapshot(0));
  click("Save");
  await screen.findByText("recovery");
  fireEvent.change(screen.getByLabelText("Draft"), {
    target: { value: "Changed" },
  });
  click("Retry write");
  await screen.findByText("recovery");
  expect(methods()).toEqual(["POST", "POST"]);
  const [first, retry] = fetch.mock.calls;
  expect(first?.[1]?.body).toBe('{"name":"First"}');
  expect(new Headers(first?.[1]?.headers).get("Idempotency-Key")).toBeTruthy();
  expect(retry?.[1]).toMatchObject({
    headers: first?.[1]?.headers,
    body: first?.[1]?.body,
  });
  click("Cancel");
  click("Close");
  await screen.findByText("Count 0");
  click("Open");
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  fireEvent.submit(screen.getByRole("form"));
  expect(screen.getByText("needsReconciliation")).toBeVisible();
  expect(methods()).toEqual(["POST", "POST", "GET"]);
});

test("CACHE-02: expiry refreshes once even when the reconciliation alert is dismissed", async () => {
  const { fetch, methods } = setup();
  // The server cooldown already exceeds the entire safe replay window.
  fetch
    .mockResolvedValueOnce(
      new Response(null, {
        status: 503,
        headers: { "Retry-After": "86400" },
      }),
    )
    .mockResolvedValueOnce(snapshot(4));
  click("Save");
  await screen.findByText("Count 4");
  await act(async () => click("Dismiss"));
  expect(screen.getByText("needsReconciliation")).toBeVisible();
  expect(methods()).toEqual(["POST", "GET"]);
});

test("CACHE-03: default invalidation alone reuses the initial request without cached data", async () => {
  const old = deferred();
  const { client, queryKey, fetch, methods } = setup({ initial: old.promise });
  const invalidation = client.invalidateQueries({ queryKey });
  expect(methods()).toEqual(["GET"]);
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
  await act(async () => {
    old.resolve(snapshot(1));
    await invalidation;
  });
  expect(client.getQueryState(queryKey)).toMatchObject({
    data: 1,
    isInvalidated: false,
  });
  expect(methods()).toEqual(["GET"]);
});

test.each(["initial", "background"])(
  "CACHE-03: confirmation replaces the %s GET even when Fetch ignores abort",
  async (kind) => {
    const old = deferred();
    const fresh = deferred();
    const { client, queryKey, fetch, methods } = setup({
      initial: kind === "initial" ? old.promise : undefined,
    });
    if (kind === "background") {
      fetch.mockReturnValueOnce(old.promise);
      void client.refetchQueries({ queryKey });
    }
    expect(methods()).toEqual(["GET"]);
    fetch.mockResolvedValueOnce(saved()).mockReturnValueOnce(fresh.promise);
    click("Save");
    await screen.findByText("succeeded");
    expect(methods()).toEqual(["GET", "POST", "GET"]);
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
    expect(fetch.mock.calls[2]?.[1]?.signal?.aborted).toBe(false);
    expect(client.getQueryData(queryKey)).toBe(
      kind === "background" ? 2 : undefined,
    );
    fresh.resolve(snapshot(9));
    await screen.findByText("Count 9");
    await act(async () => old.resolve(snapshot(1)));
    expect(client.getQueryData(queryKey)).toBe(9);
    expect(methods()).toEqual(["GET", "POST", "GET"]);
  },
);

test.each(["cancellation", "refetch"])(
  "CACHE-04: same-user login during %s stops the old refresh and isolates each client",
  async (stage) => {
    const late = deferred();
    const pause = deferred<void>();
    const { client, queryKey, fetch, methods, report, unmount } = setup({
      initial: stage === "cancellation" ? late.promise : undefined,
    });
    const other = verifiedClient();
    const otherKey = collection(other).queryKey;
    other.setQueryData(otherKey, 8);
    const before = other.getQueryState(otherKey);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fetch.mockResolvedValueOnce(saved());
    if (stage === "cancellation") {
      // Hold the continuation after real cancellation, before invalidation.
      const cancel = client.cancelQueries.bind(client);
      vi.spyOn(client, "cancelQueries").mockImplementationOnce(
        async (filters) => {
          await cancel(filters);
          await pause.promise;
        },
      );
    } else fetch.mockReturnValueOnce(late.promise);
    click("Save");
    await screen.findByText("succeeded");
    expect(methods()).toEqual(
      stage === "cancellation" ? ["GET", "POST"] : ["POST", "GET"],
    );
    const signal = fetch.mock.calls.find(
      ([, init]) => init?.method === "GET",
    )?.[1]?.signal;
    expect(signal?.aborted).toBe(stage === "cancellation");

    fetch.mockResolvedValueOnce(
      Response.json({ data: session, redirect: false }),
    );
    await act(async () => {
      await signIn(client, api, credentials, new AbortController().signal);
      expect(signal?.aborted).toBe(true);
      // Retire the old observer before React can mount a new generation's read.
      unmount();
    });
    const nextKey = collection(client).queryKey;
    expect(nextKey).not.toEqual(queryKey);
    client.setQueryData(nextKey, 11);
    const replacement = client.getQueryState(nextKey);
    await act(async () => {
      pause.resolve();
      late.resolve(snapshot(1));
    });
    expect(invalidate).toHaveBeenCalledTimes(stage === "cancellation" ? 0 : 1);
    expect(client.getQueryState(queryKey)).toBeUndefined();
    expect(client.getQueryState(nextKey)).toBe(replacement);
    expect(other.getQueryState(otherKey)).toBe(before);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(report).not.toHaveBeenCalled();
  },
);

test("CACHE-05: a failed background refresh preserves confirmed success and data, and read retry only sends GET", async () => {
  const refresh = deferred();
  const { fetch, methods, report, client, queryKey } = setup();
  fetch.mockResolvedValueOnce(saved()).mockReturnValueOnce(refresh.promise);
  click("Save");
  await screen.findByText("succeeded");
  await screen.findByText("Refreshing");
  expect(screen.getByText("Count 2")).toBeVisible();
  refresh.resolve(rejection(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText("Retry read");
  expect(report).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ status: 503 }),
  );
  expect(client.getQueryState(queryKey)).toMatchObject({
    data: 2,
    status: "error",
    isInvalidated: true,
  });
  expect(screen.getByText("succeeded")).toBeVisible();
  expect(methods()).toEqual(["POST", "GET"]);
  fetch.mockResolvedValueOnce(snapshot(9));
  click("Retry read");
  await screen.findByText("Count 9");
  expect(screen.queryByText("Retry read")).not.toBeInTheDocument();
  expect(screen.getByText("succeeded")).toBeVisible();
  expect(methods()).toEqual(["POST", "GET", "GET"]);
});

test("CACHE-06: local validation, preparation failure, duplicates and a definitive validation rejection skip refresh", async () => {
  const { fetch, methods, client, queryKey } = setup();
  const before = client.getQueryState(queryKey);
  const draft = screen.getByLabelText("Draft");
  fireEvent.change(draft, { target: { value: "" } });
  click("Save");
  expect(screen.getByText("ready")).toBeVisible();
  fireEvent.change(draft, { target: { value: "Valid" } });
  vi.spyOn(crypto, "randomUUID").mockImplementationOnce(() => {
    throw new Error("Unavailable");
  });
  click("Save");
  expect(screen.getByText("localFailure")).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();

  const pending = deferred();
  fetch.mockReturnValueOnce(pending.promise);
  click("Save");
  click("Save");
  pending.resolve(rejection(422, "VALIDATION_ERROR"));
  await screen.findByText("rejected");
  expect(methods()).toEqual(["POST"]);
  expect(client.getQueryState(queryKey)).toBe(before);
});

test.each([
  ["POST", 409, "CATALOG_CONFLICT"],
  ["PATCH", 409, "VERSION_CONFLICT"],
  ["DELETE", 404, "NOT_FOUND"],
] as const)(
  "CACHE-06: %s %i %s refreshes only the affected resource and preserves the draft",
  async (method, status, code) => {
    const { fetch, methods, client } = setup({ method });
    const other = privateQuery(client, ["example", "other"], async () => 7);
    client.setQueryData(other.queryKey, 7);
    const before = client.getQueryState(other.queryKey);
    fetch
      .mockResolvedValueOnce(rejection(status, code))
      .mockResolvedValueOnce(snapshot(9));
    fireEvent.change(screen.getByLabelText("Draft"), {
      target: { value: "Edited" },
    });
    click("Save");
    await screen.findByText("Count 9");
    expect(screen.getByText("rejected")).toBeVisible();
    expect(screen.getByLabelText("Draft")).toHaveValue("Edited");
    expect(client.getQueryState(other.queryKey)).toBe(before);
    expect(methods()).toEqual([method, "GET"]);
  },
);
