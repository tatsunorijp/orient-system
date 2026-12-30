import { StrictMode } from "react";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
} from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { createApiClient } from "../../../shared/api/client";
import { ApiClientContext } from "../../../shared/api/context";
import { privateKey, sessionKey, signIn, signOut } from "../../auth";
import * as review from "../components/CategoryReview";
import { catalogCopy as copy } from "../copy";
import { categoryList, categoryDetail } from "../queries/categories";
import { catalogKeys } from "../queries/keys";
import { CatalogPage } from "./CatalogPage";

const api = createApiClient({ apiBaseUrl: "https://api.example.com" });
const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
const other = "715aa502-3805-4b2b-9acd-53ec251462d2";
const base = "/api/v1/admin/categories";
const time = "2026-12-01T00:00:00Z";
const tea = {
  id,
  name: "Tea",
  description: "Hot",
  version: 4,
  productCount: 3,
  sortOrder: 100,
  createdAt: time,
  lastUpdatedAt: time,
};
const latest = { ...tea, name: "Coffee", version: 5 };
const session = {
  user: {
    id,
    name: "Example",
    email: "example@example.com",
    role: "admin",
    isActive: true,
    lastLoginAt: null,
    createdAt: time,
    updatedAt: time,
  },
  expiresAt: new Date(Date.now() + 172800000).toISOString(),
};
const failure = (status: number, code: string) =>
  Response.json(
    { error: { code, requestId: id, message: "Private server message" } },
    { status },
  );
const page = (
  data: unknown[] = [tea],
  total = data.length,
  offset = 0,
  limit = 25,
) => Response.json({ data, pagination: { total, offset, limit } });
const detail = (data = tea, status = 200) =>
  Response.json({ data }, { status });
const held = () => {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
    this.querySelector<HTMLElement>("button,[tabindex]")?.focus();
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
});
afterAll(() => {
  Reflect.deleteProperty(HTMLDialogElement.prototype, "showModal");
  Reflect.deleteProperty(HTMLDialogElement.prototype, "close");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
});

const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const input = () => screen.getByRole("textbox", { name: copy.name });
const fill = (value: string, field: HTMLElement = input()) =>
  fireEvent.change(field, { target: { value } });
const dialog = (name: string) => within(screen.getByRole("dialog", { name }));
const create = (value = "Coffee") => {
  click(copy.create);
  fill(value);
  click(copy.submit);
};
const edit = async () => {
  click("Editar Tea");
  await screen.findByRole("textbox", { name: copy.name });
};
const confirmDelete = () => {
  click(copy.remove);
  fireEvent.click(
    dialog(copy.confirm).getByRole("button", { name: copy.remove }),
  );
};
const cancelRecovery = async () => {
  const alert = await screen.findByRole("dialog", {
    name: "No pudimos confirmar el resultado.",
  });
  fireEvent.click(within(alert).getByRole("button", { name: copy.cancel }));
  await screen.findByText(copy.uncertain);
};
function start({
  role = "admin",
  strict = false,
  first = page(),
  paused = false,
}: {
  role?: "admin" | "owner" | "user";
  strict?: boolean;
  first?: Response | Promise<Response>;
  paused?: boolean;
} = {}) {
  if (paused) onlineManager.setOnline(false);
  const client = new QueryClient();
  client.setQueryData(sessionKey, {
    status: "verified",
    session: { ...session, user: { ...session.user, role } },
  });
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockImplementationOnce(async () => first)
    .mockImplementation(async () => page());
  vi.stubGlobal("fetch", fetch);
  const tree = (request = api, cache = client) => (
    <QueryClientProvider client={cache}>
      <ApiClientContext value={request}>
        <CatalogPage role={role} />
      </ApiClientContext>
    </QueryClientProvider>
  );
  const view = render(strict ? <StrictMode>{tree()}</StrictMode> : tree());
  const writes = () =>
    fetch.mock.calls.filter(([, init]) => init?.method !== "GET");
  const urls = () => fetch.mock.calls.map(([url]) => new URL(String(url)));
  return { client, fetch, writes, urls, view, tree };
}

test("distinguishes paused, initial failure, retry, empty database and literal read-only results", async () => {
  const { fetch, client } = start({
    role: "user",
    paused: true,
    first: failure(503, "SERVICE_UNAVAILABLE"),
  });
  expect(screen.getByText(copy.offline)).toBeVisible();
  expect(fetch).not.toHaveBeenCalled();
  act(() => onlineManager.setOnline(true));
  await screen.findByText(copy.listError);
  expect(screen.queryByText(copy.empty)).toBeNull();
  fetch.mockResolvedValueOnce(page([]));
  click(copy.retry);
  await screen.findByText(copy.empty);
  fetch.mockResolvedValueOnce(
    page([
      {
        ...tea,
        description: null,
        name: "<b>Tea</b>",
        productCount: Number.MAX_SAFE_INTEGER,
      },
      { ...latest, id: other },
    ]),
  );
  await act(() =>
    client.invalidateQueries({
      queryKey: privateKey(client, catalogKeys.categories),
    }),
  );
  expect(await screen.findByText("<b>Tea</b>")).toBeVisible();
  expect(screen.getByText("—")).toBeVisible();
  expect(screen.getByText(String(Number.MAX_SAFE_INTEGER))).toBeVisible();
  expect(screen.getAllByRole("row")[1]).toHaveTextContent("<b>Tea</b>");
  expect(screen.queryByText(copy.create)).toBeNull();
  expect(screen.queryByText(copy.edit)).toBeNull();
  expect(document.querySelector("form")).toBeNull();
});

test("debounces literal search, resets the page atomically, never broadens invalid input and aborts the old page", async () => {
  const { fetch, urls } = start({ first: page([tea], 75) });
  await screen.findByText(tea.name);
  const old = held();
  fetch
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(page([latest]));
  click(copy.pagination.next);
  expect(urls()[1]?.search).toBe("?offset=25&limit=25");
  const search = screen.getByRole("searchbox");
  vi.useFakeTimers();
  fill("a", search);
  await act(() => vi.advanceTimersByTimeAsync(200));
  fill(" Café  %_ ", search);
  await act(() => vi.advanceTimersByTimeAsync(299));
  expect(fetch).toHaveBeenCalledTimes(2);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(urls()[2]?.search).toBe("?q=Caf%C3%A9++%25_&offset=0&limit=25");
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  old.resolve(page([tea], 75, 25));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText(copy.noMatches)).toBeVisible();
  fill("\u0301", search);
  await act(() => vi.advanceTimersByTimeAsync(400));
  expect(screen.getByText(copy.invalidSearch)).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(3);
  fill("  ", search);
  expect(urls()[3]?.search).toBe("?offset=0&limit=25");
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText(latest.name)).toBeVisible();
  expect(screen.queryByText(tea.name)).toBeNull();
});

test.each([0, 25])(
  "corrects the final page once after deletion with total %i",
  async (total) => {
    const { fetch, urls, writes } = start({ first: page([tea], 26) });
    await screen.findByText(tea.name);
    fetch
      .mockResolvedValueOnce(page([tea], 26, 25))
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(page([], total, 25))
      .mockResolvedValueOnce(page(total ? [latest] : [], total));
    click(copy.pagination.next);
    await screen.findByText(tea.name);
    await edit();
    fill("Unsaved");
    click(copy.remove);
    expect(
      dialog(copy.confirm).getByText(copy.confirmText(tea.name)),
    ).toBeVisible();
    fireEvent.click(
      dialog(copy.confirm).getByRole("button", { name: copy.cancel }),
    );
    expect(input()).toHaveValue("Unsaved");
    confirmDelete();
    await screen.findByText(copy.success.DELETE);
    await screen.findByText(total ? latest.name : copy.empty);
    expect(urls().map((url) => url.searchParams.get("offset"))).toEqual([
      "0",
      "25",
      null,
      null,
      "25",
      "0",
    ]);
    expect(urls()[3]?.pathname + String(urls()[3]?.search)).toBe(
      base + "/" + id + "?expectedVersion=4",
    );
    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.[1]?.body).toBeUndefined();
    expect(screen.getByRole("searchbox")).toHaveFocus();
  },
);

test("validates before dispatch, preserves drafts and refreshes only name conflicts", async () => {
  const { fetch, writes } = start({ role: "owner" });
  await screen.findByText(tea.name);
  const keys = vi.spyOn(crypto, "randomUUID");
  click(copy.create);
  fill("  ");
  click(copy.submit);
  expect(input()).toHaveAccessibleDescription(copy.invalidName);
  expect(keys).not.toHaveBeenCalled();
  fill("  Tea ");
  fill("  Hot\n drinks  ", screen.getByLabelText(copy.description));
  fetch.mockResolvedValueOnce(failure(409, "CATEGORY_NAME_CONFLICT"));
  click(copy.submit);
  await screen.findByText(copy.duplicate);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(input()).toHaveValue("  Tea ");
  expect(input()).toHaveFocus();
  expect(writes()[0]?.[1]?.body).toBe(
    JSON.stringify({ name: "Tea", description: "Hot\n drinks" }),
  );
  for (const [status, code, message] of [
    [422, "VALIDATION_ERROR", copy.validation],
    [413, "FILE_TOO_LARGE", copy.tooLarge],
    [403, "CSRF_INVALID", copy.csrf],
  ] as const) {
    fetch.mockResolvedValueOnce(failure(status, code));
    fill(code);
    click(copy.submit);
    await screen.findByText(message);
    expect(input()).toHaveValue(code);
    expect(screen.queryByText("Private server message")).toBeNull();
  }
  keys.mockImplementationOnce(() => {
    throw Error("unavailable");
  });
  click(copy.submit);
  await screen.findByText("No se pudo enviar la solicitud.");
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(writes()).toHaveLength(4);
});

test("requires a fresh detail on every opening, retains the draft across background changes and closes missing paths", async () => {
  const { fetch, client, writes } = start();
  await screen.findByText(tea.name);
  const key = categoryDetail(client, api, id).queryKey;
  client.setQueryData(key, latest);
  const read = held();
  fetch.mockReturnValueOnce(read.promise).mockResolvedValueOnce(detail());
  click("Editar Tea");
  expect(screen.getByText(copy.loadingDetail)).toBeVisible();
  expect(screen.queryByLabelText(copy.name)).toBeNull();
  read.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.detailError);
  click(copy.retry);
  await screen.findByDisplayValue(tea.name);
  fill("Draft");
  fetch.mockResolvedValueOnce(detail(latest));
  await act(() => client.invalidateQueries({ queryKey: key }));
  await screen.findByText(copy.changed);
  expect(input()).toHaveValue("Draft");
  expect(button(copy.save)).toBeDisabled();
  click(copy.adopt);
  expect(input()).toHaveValue("Draft");
  click(copy.cancel);
  fetch
    .mockResolvedValueOnce(failure(404, "NOT_FOUND"))
    .mockResolvedValueOnce(page([]));
  click("Editar Tea");
  await screen.findByText(copy.missing);
  await screen.findByText(copy.empty);
  expect(screen.queryByLabelText(copy.name)).toBeNull();
  expect(writes()).toHaveLength(0);
});

test("a wrong PATCH ID is uncertain and explicit retry replays exact bytes, key, path and original version", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  fetch
    .mockResolvedValueOnce(detail())
    .mockResolvedValueOnce(detail({ ...tea, id: other }))
    .mockResolvedValueOnce(detail())
    .mockResolvedValueOnce(page([latest]));
  await edit();
  fill("   ", screen.getByLabelText(copy.description));
  const keys = vi.spyOn(crypto, "randomUUID");
  const form = input().closest("form");
  if (!form) throw Error("Expected form");
  fireEvent.submit(form);
  fireEvent.submit(form);
  await screen.findByText("No pudimos confirmar el resultado.");
  expect(fetch).toHaveBeenCalledTimes(3);
  click("Intentar de nuevo");
  await screen.findByText(copy.success.PATCH);
  await screen.findByText(latest.name);
  expect(keys).toHaveBeenCalledTimes(1);
  expect(writes()).toHaveLength(2);
  for (const [url, init] of writes()) {
    expect(String(url)).toBe("https://api.example.com" + base + "/" + id);
    expect(init?.method).toBe("PATCH");
    expect(JSON.parse(String(init?.body))).toEqual({
      name: tea.name,
      description: null,
      expectedVersion: 4,
    });
    expect(new Headers(init?.headers).get("Idempotency-Key")).toBe(
      keys.mock.results[0]?.value,
    );
  }
  expect(writes()[0]?.[1]?.body).toBe(writes()[1]?.[1]?.body);
  expect(screen.getAllByText(copy.success.PATCH)).toHaveLength(1);
});

test.each(["initial", "background"])(
  "cancels an obsolete %s list request before the single scoped refresh",
  async (phase) => {
    const { fetch, client, urls, writes } = start({ first: page([tea], 30) });
    await screen.findByText(tea.name);
    const inactive = categoryList(client, api, { q: "other" }).queryKey;
    const item = categoryDetail(client, api, other).queryKey;
    const unrelated = privateKey(client, ["other"]);
    client.setQueryData(inactive, {
      data: [],
      pagination: { offset: 0, limit: 25, total: 0 },
    });
    client.setQueryData(item, latest);
    client.setQueryData(unrelated, true);
    const otherClient = new QueryClient();
    otherClient.setQueryData(item, latest);
    const old = held();
    fetch
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(detail(tea, 201))
      .mockResolvedValueOnce(page([latest], 30, phase === "initial" ? 25 : 0));
    if (phase === "initial") click(copy.pagination.next);
    else {
      void client.refetchQueries({ type: "active" });
      await screen.findByText(copy.updating);
    }
    await screen.findByText(phase === "initial" ? copy.loading : copy.updating);
    create();
    await screen.findByText(copy.success.POST);
    await screen.findByText(latest.name);
    expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    await act(async () =>
      old.resolve(page([tea], 30, phase === "initial" ? 25 : 0)),
    );
    expect(screen.queryByText(tea.name)).toBeNull();
    expect(urls()[1]?.href).toBe(urls()[3]?.href);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(writes()).toHaveLength(1);
    for (const key of [inactive, item])
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
    expect(otherClient.getQueryState(item)?.isInvalidated).toBe(false);
  },
);

test("a confirmed historical result stays successful when the active read fails and retry only reads", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  const read = held();
  fetch
    .mockResolvedValueOnce(detail(latest, 201))
    .mockReturnValueOnce(read.promise)
    .mockResolvedValueOnce(page([latest]));
  create();
  await screen.findByText(copy.success.POST);
  await screen.findByText(copy.updating);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(latest.name)).toBeNull();
  read.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.stale);
  expect(screen.getByText(tea.name)).toBeVisible();
  expect(screen.getByText(copy.success.POST)).toBeVisible();
  click(copy.retry);
  await screen.findByText(latest.name);
  expect(writes()).toHaveLength(1);
});

test("repair after a synchronous commit exception requires explicit review and cannot resend", async () => {
  const { fetch, client, writes } = start();
  await screen.findByText(tea.name);
  vi.spyOn(client, "cancelQueries").mockImplementationOnce(() => {
    throw Error("Local failure");
  });
  fetch
    .mockResolvedValueOnce(detail(latest, 201))
    .mockResolvedValueOnce(page([latest]))
    .mockResolvedValueOnce(page([latest]))
    .mockResolvedValueOnce(page([{ ...tea, id: other }, latest]));
  create();
  await screen.findByText(copy.repair);
  expect(button(copy.submit)).toBeDisabled();
  await screen.findByText(latest.name);
  click(copy.review);
  await screen.findByText(copy.reviewed);
  click(copy.reviewed);
  expect(button(copy.create)).toBeEnabled();
  await screen.findByText(tea.name);
  expect(fetch).toHaveBeenCalledTimes(5);
  expect(writes()).toHaveLength(1);
});

async function reviewDelayedCreate() {
  const app = start();
  const { client, fetch, urls } = app;
  await screen.findByText(tea.name);
  const keys = vi.spyOn(crypto, "randomUUID");
  const list = categoryList(client, api, {}).queryKey;
  fetch
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(page());
  create();
  await cancelRecovery();
  await waitFor(() =>
    expect(client.getQueryState(list)?.dataUpdateCount).toBe(2),
  );
  click(copy.cancel);
  expect(screen.queryByText(latest.name)).toBeNull();
  const coffee = { ...latest, id: other, version: 1 };
  fetch.mockResolvedValueOnce(page([coffee]));
  click(copy.review);
  await screen.findByText(copy.acceptMatch);
  expect(urls().map((url) => url.searchParams.get("q"))).toEqual([
    null,
    null,
    null,
    coffee.name,
  ]);
  expect(client.getQueryData(list)?.data).toEqual([tea]);
  expect(button(copy.create)).toBeDisabled();
  return { ...app, keys, list, coffee };
}

test("refreshes the visible list once after accepting a delayed create on a different search key", async () => {
  const { client, fetch, urls, writes, keys, list, coffee } =
    await reviewDelayedCreate();
  const inactive = categoryList(client, api, { q: coffee.name }).queryKey;
  const unrelated = privateKey(client, ["other"]);
  const independent = new QueryClient();
  client.setQueryData(unrelated, true);
  independent.setQueryData(list, client.getQueryData(list));
  expect(client.getQueryState(inactive)?.isInvalidated).toBe(false);
  const old = held();
  fetch
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(page([tea, coffee]));
  void client.refetchQueries({ queryKey: list, exact: true });
  await screen.findByText(copy.updating);
  const cancel = vi.spyOn(client, "cancelQueries");
  const invalidate = vi.spyOn(client, "invalidateQueries");
  const accept = button(copy.acceptMatch);
  act(() => {
    accept.click();
    accept.click();
  });
  expect(cancel).toHaveBeenCalledTimes(1);
  await screen.findByRole("button", { name: "Editar Coffee" });
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[4]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => old.resolve(page()));
  expect(client.getQueryData(list)?.data).toEqual([tea, coffee]);
  expect(client.getQueryState(inactive)?.isInvalidated).toBe(true);
  expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
  expect(independent.getQueryState(list)?.isInvalidated).toBe(false);
  expect(independent.getQueryData(list)?.data).toEqual([tea]);
  expect(fetch).toHaveBeenCalledTimes(6);
  expect(urls().at(-1)?.href).toBe(urls()[0]?.href);
  expect(writes()).toHaveLength(1);
  expect(keys).toHaveBeenCalledTimes(1);
  expect(new Headers(writes()[0]?.[1]?.headers).get("Idempotency-Key")).toBe(
    keys.mock.results[0]?.value,
  );
  expect(screen.queryByText(copy.success.POST)).toBeNull();
});

test("a failed resolution refresh stays a read error and an old callback cannot settle the next review", async () => {
  const inspection = vi.spyOn(review, "CategoryReview");
  const { client, fetch, writes, coffee } = await reviewDelayedCreate();
  const resolve = inspection.mock.lastCall?.[0].workflow.resolve;
  if (!resolve) throw Error("Missing review callback");
  const read = held();
  fetch
    .mockReturnValueOnce(read.promise)
    .mockResolvedValueOnce(page([tea, coffee]));
  click(copy.acceptMatch);
  await screen.findByText(copy.updating);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText(copy.uncertain)).toBeNull();
  read.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.stale);
  expect(screen.getByText(tea.name)).toBeVisible();
  click(copy.retry);
  await screen.findByText(coffee.name);
  expect(fetch.mock.calls.slice(4).map(([, init]) => init?.method)).toEqual([
    "GET",
    "GET",
  ]);
  expect(writes()).toHaveLength(1);
  fetch
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(page([tea, coffee]));
  create("Tea");
  await cancelRecovery();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(8));
  click(copy.review);
  await screen.findByText(copy.acceptMatch);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  await act(async () => resolve());
  expect(invalidate).not.toHaveBeenCalled();
  expect(button(copy.create)).toBeDisabled();
  expect(button(copy.acceptMatch)).toBeEnabled();
  expect(writes()).toHaveLength(2);
});

test.each(["cancellation", "refetch"])(
  "retires the original session during resolution %s",
  async (phase) => {
    const { client, fetch, list, coffee } = await reviewDelayedCreate();
    const old = held();
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const cancel = client.cancelQueries.bind(client);
    const cancellation = vi.spyOn(client, "cancelQueries");
    if (phase === "cancellation") {
      cancellation.mockImplementationOnce(async (filters) => {
        await cancel(filters);
        await old.promise;
      });
    } else fetch.mockReturnValueOnce(old.promise);
    click(copy.acceptMatch);
    expect(cancellation).toHaveBeenCalledExactlyOnceWith({
      queryKey: privateKey(client, catalogKeys.categories),
    });
    if (phase === "refetch") await screen.findByText(copy.updating);
    expect(screen.queryByRole("dialog")).toBeNull();
    fetch
      .mockResolvedValueOnce(Response.json({ data: session, redirect: false }))
      .mockResolvedValueOnce(page([coffee]));
    await act(() =>
      signIn(
        client,
        api,
        { email: session.user.email, password: "fixture" },
        new AbortController().signal,
      ),
    );
    await screen.findByText(coffee.name);
    if (phase === "refetch")
      expect(fetch.mock.calls[4]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => old.resolve(page()));
    expect(invalidate).toHaveBeenCalledTimes(phase === "refetch" ? 1 : 0);
    expect(client.getQueryState(list)).toBeUndefined();
    expect(
      client.getQueryData(categoryList(client, api, {}).queryKey)?.data,
    ).toEqual([coffee]);
    expect(screen.queryByText(tea.name)).toBeNull();
    expect(screen.queryByText(copy.uncertain)).toBeNull();
  },
);

test("an uncertain create survives direct submit, closing, filtering and unsuccessful or absent review under Strict Mode", async () => {
  const { fetch, client, writes, urls } = start({ strict: true });
  await screen.findByText(tea.name);
  const initial = fetch.mock.calls.length;
  const keys = vi.spyOn(crypto, "randomUUID");
  fetch.mockRejectedValueOnce(new Error("offline"));
  create(" Café ");
  await cancelRecovery();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(initial + 2));
  const form = input().closest("form");
  if (!form) throw Error("Expected form");
  fireEvent.submit(form);
  click(copy.cancel);
  expect(button(copy.create)).toBeDisabled();
  expect(button("Editar Tea")).toBeDisabled();
  fill("other", screen.getByRole("searchbox"));
  await waitFor(() =>
    expect(urls().at(-1)?.searchParams.get("q")).toBe("other"),
  );
  fetch.mockImplementation(async (url) =>
    new URL(String(url)).searchParams.get("q") === "Café" ? page([]) : page(),
  );
  const invalidate = vi.spyOn(client, "invalidateQueries");
  click(copy.review);
  await screen.findByText(copy.noEvidence);
  expect(urls().at(-1)?.searchParams.get("q")).toBe("Café");
  expect(screen.queryByText(copy.acceptMatch)).toBeNull();
  fetch
    .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
    .mockResolvedValueOnce(page([{ ...tea, name: "Cafeteria" }]))
    .mockResolvedValueOnce(page([{ ...tea, name: "CAFE" }]));
  click(copy.reviewAgain);
  await screen.findByText(copy.stale);
  expect(button(copy.create)).toBeDisabled();
  click(copy.retry);
  await screen.findByText("Cafeteria");
  expect(screen.queryByText(copy.acceptMatch)).toBeNull();
  click(copy.reviewAgain);
  await screen.findByText(copy.acceptMatch);
  expect(button(copy.create)).toBeDisabled();
  expect(screen.getByText(copy.authorship)).toBeVisible();
  expect(invalidate).not.toHaveBeenCalled();
  click(copy.acceptMatch);
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1));
  expect(
    urls().filter((url) => url.searchParams.get("q") === "other"),
  ).toHaveLength(2);
  expect(screen.getByRole("searchbox")).toHaveValue("other");
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  expect(button(copy.create)).toBeEnabled();
  expect(writes()).toHaveLength(1);
  expect(keys).toHaveBeenCalledTimes(1);
});

test.each(["PATCH", "DELETE"] as const)(
  "refreshes the last page after a delayed %s and corrects it only if empty",
  async (method) => {
    const firstRow = { ...latest, id: other, name: "Black tea" };
    const { fetch, client, writes, urls } = start({
      first: page([firstRow], 26),
    });
    await screen.findByText(firstRow.name);
    const last = categoryList(client, api, { offset: 25 }).queryKey;
    fetch
      .mockResolvedValueOnce(page([tea], 26, 25))
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
      .mockResolvedValueOnce(page([tea], 26, 25))
      .mockResolvedValueOnce(detail());
    click(copy.pagination.next);
    await screen.findByText(tea.name);
    await edit();
    if (method === "DELETE") confirmDelete();
    else {
      fill(latest.name);
      click(copy.save);
    }
    await cancelRecovery();
    await waitFor(() =>
      expect(client.getQueryState(last)?.dataUpdateCount).toBe(2),
    );
    click(copy.cancel);
    expect(client.getQueryData(last)?.data).toEqual([tea]);
    expect(button("Editar Tea")).toBeDisabled();
    const deleted = method === "DELETE";
    fetch.mockResolvedValueOnce(
      deleted ? failure(404, "NOT_FOUND") : detail(latest),
    );
    click(copy.review);
    await screen.findByText(copy.reviewed);
    expect(urls().at(-1)?.pathname).toBe(base + "/" + id);
    expect(button("Editar Tea")).toBeDisabled();
    if (deleted)
      fetch
        .mockResolvedValueOnce(page([], 25, 25))
        .mockResolvedValueOnce(page([firstRow], 25));
    else fetch.mockResolvedValueOnce(page([latest], 26, 25));
    click(copy.reviewed);
    await screen.findByText(deleted ? firstRow.name : latest.name);
    expect(screen.queryByText(tea.name)).toBeNull();
    expect(screen.queryByText(copy.success[method])).toBeNull();
    expect(urls().map((url) => url.searchParams.get("offset"))).toEqual([
      "0",
      "25",
      null,
      null,
      "25",
      null,
      null,
      "25",
      ...(deleted ? ["0"] : []),
    ]);
    if (!deleted) expect(client.getQueryData(last)?.data).toEqual([latest]);
    expect(writes()).toHaveLength(1);
    expect(writes()[0]?.[1]?.method).toBe(method);
  },
);

test.each(["PATCH", "DELETE"])(
  "requires explicit original-target evidence after uncertain %s",
  async (method) => {
    const { fetch, writes, urls } = start();
    await screen.findByText(tea.name);
    fetch
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"));
    await edit();
    if (method === "PATCH") {
      fill("Draft");
      click(copy.save);
    } else confirmDelete();
    await screen.findByText("Intentar de nuevo");
    expect(fetch).toHaveBeenCalledTimes(3);
    fetch
      .mockResolvedValueOnce(failure(409, "VERSION_CONFLICT"))
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(detail());
    click("Intentar de nuevo");
    await screen.findByText(copy.uncertain);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(6));
    click("Volver");
    click(copy.cancel);
    expect(fetch).toHaveBeenCalledTimes(6);
    fetch
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "NOT_FOUND", message: "untrusted", requestId: id } },
          { status: 404, headers: { "X-Request-Id": other } },
        ),
      )
      .mockResolvedValueOnce(
        method === "DELETE" ? failure(404, "NOT_FOUND") : detail(latest),
      );
    click(copy.review);
    await screen.findByText(copy.noEvidence);
    expect(screen.queryByText(copy.reviewed)).toBeNull();
    click(copy.reviewAgain);
    await screen.findByText(copy.detailError);
    expect(screen.queryByText(copy.reviewed)).toBeNull();
    click(copy.retry);
    await screen.findByText(copy.reviewed);
    expect(urls().at(-1)?.pathname).toBe(base + "/" + id);
    expect(button(copy.create)).toBeDisabled();
    expect(fetch).toHaveBeenCalledTimes(9);
    fetch.mockResolvedValueOnce(
      method === "DELETE" ? page([]) : page([latest]),
    );
    click(copy.reviewed);
    await screen.findByText(method === "DELETE" ? copy.empty : latest.name);
    expect(fetch).toHaveBeenCalledTimes(10);
    expect(button(copy.create)).toBeEnabled();
    expect(
      screen.queryByText(
        copy.success[method === "DELETE" ? "DELETE" : "PATCH"],
      ),
    ).toBeNull();
    const requests = writes();
    expect(requests).toHaveLength(2);
    expect(String(requests[0]?.[0])).toBe(String(requests[1]?.[0]));
    expect(requests[0]?.[1]?.headers).toEqual(requests[1]?.[1]?.headers);
    expect(requests[0]?.[1]?.body).toBe(requests[1]?.[1]?.body);
  },
);

test.each(["VERSION_CONFLICT", "CATALOG_CONFLICT", "NOT_FOUND"])(
  "keeps the original draft until explicit review after %s",
  async (code) => {
    const { fetch, writes } = start();
    await screen.findByText(tea.name);
    fetch
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(failure(code === "NOT_FOUND" ? 404 : 409, code))
      .mockResolvedValueOnce(page([latest]))
      .mockResolvedValueOnce(detail(latest));
    await edit();
    fill("Draft");
    click(copy.save);
    await screen.findByText(copy.conflict);
    await screen.findByText(latest.name);
    expect(input()).toHaveValue("Draft");
    expect(button(copy.save)).toBeDisabled();
    expect(button(copy.remove)).toBeDisabled();
    const reviewed = { ...latest, name: "Espresso", version: 6 };
    fetch.mockResolvedValueOnce(
      code === "NOT_FOUND" ? failure(404, "NOT_FOUND") : detail(reviewed),
    );
    click(copy.review);
    if (code === "NOT_FOUND") {
      await screen.findByText(copy.reviewed);
      fetch.mockResolvedValueOnce(page([]));
      click(copy.reviewed);
      expect(screen.queryByRole("dialog")).toBeNull();
      await screen.findByText(copy.empty);
      expect(fetch).toHaveBeenCalledTimes(7);
      expect(writes()).toHaveLength(1);
    } else {
      await screen.findByText(copy.adopt);
      expect(dialog(copy.review).getByText(reviewed.name)).toBeVisible();
      expect(screen.getByText(latest.name)).toBeVisible();
      fetch
        .mockResolvedValueOnce(page([reviewed]))
        .mockResolvedValueOnce(detail(reviewed));
      click(copy.adopt);
      await screen.findByRole("button", { name: "Editar Espresso" });
      await waitFor(() => expect(button(copy.save)).toBeEnabled());
      expect(fetch).toHaveBeenCalledTimes(8);
      expect(input()).toHaveValue("Draft");
      expect(writes()).toHaveLength(1);
      const saved = { ...reviewed, name: "Draft", version: 7 };
      fetch
        .mockResolvedValueOnce(detail(saved))
        .mockResolvedValueOnce(page([saved]));
      click(copy.save);
      await screen.findByText(copy.success.PATCH);
      await screen.findByText(saved.name);
      expect(fetch).toHaveBeenCalledTimes(10);
      expect(
        writes().map(
          ([, init]) => JSON.parse(String(init?.body)).expectedVersion,
        ),
      ).toEqual([4, 6]);
      expect(writes()[0]?.[1]?.headers).not.toEqual(writes()[1]?.[1]?.headers);
    }
  },
);

test("expiry leaves a persistent obligation and refreshes once even after alert dismissal", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  fetch.mockResolvedValueOnce(
    new Response(null, { status: 503, headers: { "Retry-After": "86400" } }),
  );
  create();
  await screen.findByText(copy.uncertain);
  click("Volver");
  click(copy.cancel);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(button(copy.create)).toBeDisabled();
  expect(writes()).toHaveLength(1);
});

test.each(["pending", "recovery", "review", "refresh", "detail"])(
  "retires %s on identical same-user sign-in, including late transport and cancellation",
  async (phase) => {
    const { fetch, client } = start();
    await screen.findByText(tea.name);
    const old = held();
    const original = categoryList(client, api, {}).queryKey;
    const invalidate = vi.spyOn(client, "invalidateQueries");
    if (phase === "detail") {
      fetch.mockReturnValueOnce(old.promise);
      click("Editar Tea");
    } else if (phase === "refresh") {
      const real = client.cancelQueries.bind(client);
      vi.spyOn(client, "cancelQueries").mockImplementationOnce(
        async (filters) => {
          await real(filters);
          await old.promise;
        },
      );
      fetch.mockResolvedValueOnce(detail(latest, 201));
      create();
      await screen.findByText(copy.success.POST);
    } else if (phase === "pending") {
      fetch.mockReturnValueOnce(old.promise);
      create();
    } else {
      fetch.mockRejectedValueOnce(new Error("offline"));
      create();
      await screen.findByText("Intentar de nuevo");
      if (phase === "review") {
        await cancelRecovery();
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
        click(copy.cancel);
        fetch.mockReturnValueOnce(old.promise);
        click(copy.review);
      }
    }
    const before = invalidate.mock.calls.length;
    fetch
      .mockResolvedValueOnce(Response.json({ data: session, redirect: false }))
      .mockResolvedValueOnce(page([latest]));
    await act(() =>
      signIn(
        client,
        api,
        { email: session.user.email, password: "fixture" },
        new AbortController().signal,
      ),
    );
    await act(async () =>
      old.resolve(detail(tea, phase === "pending" ? 201 : 200)),
    );
    await screen.findByText(latest.name);
    expect(client.getQueryState(original)).toBeUndefined();
    expect(invalidate).toHaveBeenCalledTimes(before);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(copy.success.POST)).toBeNull();
    expect(screen.queryByText(copy.uncertain)).toBeNull();
    expect(button(copy.create)).toBeEnabled();
  },
);

test.each(["logout", "unmount", "installation"])(
  "drops the pending owner on %s",
  async (phase) => {
    const { fetch, view, tree, client } = start();
    await screen.findByText(tea.name);
    const old = held();
    fetch.mockReturnValueOnce(old.promise);
    create();
    if (phase === "logout") {
      fetch.mockResolvedValueOnce(Response.json({ success: true }));
      await act(() => signOut(client, api, new AbortController().signal));
    } else if (phase === "unmount") view.unmount();
    else {
      const next = new QueryClient();
      next.setQueryData(sessionKey, { status: "verified", session });
      fetch.mockResolvedValueOnce(page([latest]));
      view.rerender(
        tree(
          createApiClient({ apiBaseUrl: "https://other.example.com" }),
          next,
        ),
      );
      await screen.findByText(latest.name);
    }
    expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
    await act(async () => old.resolve(detail(tea, 201)));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(copy.success.POST)).toBeNull();
  },
);

test("a late result from another selection cannot populate a reopened editor", async () => {
  const { fetch } = start({ first: page([tea, { ...latest, id: other }]) });
  await screen.findByText(tea.name);
  const old = held();
  fetch
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(detail({ ...latest, id: other }));
  click("Editar Tea");
  click(copy.close);
  click("Editar Coffee");
  await screen.findByDisplayValue(latest.name);
  await act(async () => old.resolve(detail()));
  expect(input()).toHaveValue(latest.name);
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
});

test("rechecks role at admission even before the protected outlet renders", async () => {
  const { client, writes } = start();
  await screen.findByText(tea.name);
  click(copy.create);
  fill("Draft");
  client.setQueryData(sessionKey, {
    status: "verified",
    session: { ...session, user: { ...session.user, role: "user" } },
  });
  click(copy.submit);
  expect(writes()).toHaveLength(0);
});

test("a cached previous visit cannot admit a new write until the returning list is verified", async () => {
  const { client, fetch, view, tree } = start();
  await screen.findByText(tea.name);
  view.unmount();
  const fresh = held();
  fetch.mockReturnValueOnce(fresh.promise);
  render(tree(api, client));
  expect(button(copy.create)).toBeDisabled();
  fresh.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.stale);
  expect(button(copy.create)).toBeDisabled();
  click(copy.retry);
  await waitFor(() => expect(button(copy.create)).toBeEnabled());
});

test("does not accept an obsolete exact match after abandoning a create review and reopening it", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  fetch.mockRejectedValueOnce(new Error("offline"));
  create();
  await cancelRecovery();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  click(copy.cancel);
  const old = held();
  fetch.mockReturnValueOnce(old.promise).mockResolvedValueOnce(page([]));
  click(copy.review);
  click(copy.close);
  expect(fetch.mock.calls[3]?.[1]?.signal?.aborted).toBe(true);
  click(copy.review);
  await screen.findByText(copy.noEvidence);
  await act(async () => old.resolve(page([latest])));
  expect(screen.queryByText(copy.acceptMatch)).toBeNull();
  expect(button(copy.create)).toBeDisabled();
  expect(writes()).toHaveLength(1);
});
