import { StrictMode } from "react";
import {
  QueryClient,
  QueryClientProvider,
  onlineManager,
  focusManager,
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
import { afterEach, expect, test, vi } from "vitest";
import { createApiClient } from "../../../shared/api/client";
import { ApiClientContext } from "../../../shared/api/context";
import { privateKey, sessionKey, signIn, signOut } from "../../auth";
import * as design from "../../../design-system";
import * as editor from "../components/CategoryEditor";
import type { CategoryDTO } from "../api/categories";
import { catalogCopy as copy } from "../copy";
import { categoryList, categoryDetail } from "../queries/catalog";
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
const detail = (data: CategoryDTO = tea, status = 200) =>
  Response.json({ data }, { status });
const held = () => {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onlineManager.setOnline(true);
  focusManager.setFocused(undefined);
});

const blocker = () =>
  document.querySelector<HTMLDialogElement>(
    'dialog[data-ui="loading-modal"][open]',
  );
const idle = () => waitFor(() => expect(blocker()).toBeNull());
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const input = () => screen.getByRole("textbox", { name: copy.name });
const fill = (value: string, field: HTMLElement = input()) =>
  fireEvent.change(field, { target: { value } });
const dialog = (name: string) => within(screen.getByRole("dialog", { name }));
const submitForm = () => {
  const form = input().closest("form");
  if (!form) throw Error("Expected form");
  fireEvent.submit(form);
};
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
  await screen.findAllByText(copy.uncertain);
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
  // Keep category call counts independent of the initial menu tab.
  vi.stubGlobal("fetch", (url: URL, init: RequestInit) => {
    const target = new URL(url);
    if (target.pathname.endsWith("/menu"))
      return Promise.resolve(
        Response.json({
          data: { orderVersion: 1, categories: [], products: [] },
        }),
      );
    if (
      target.pathname.endsWith("/products") ||
      (target.searchParams.get("limit") === "50" &&
        !screen.queryByRole("tabpanel", { name: copy.categories }))
    )
      return Promise.resolve(
        page([], 0, 0, Number(target.searchParams.get("limit"))),
      );
    return fetch(url, init);
  });
  const tree = (request = api, cache = client) => (
    <QueryClientProvider client={cache}>
      <ApiClientContext value={request}>
        <CatalogPage role={role} />
      </ApiClientContext>
    </QueryClientProvider>
  );
  const view = render(strict ? <StrictMode>{tree()}</StrictMode> : tree());
  fireEvent.click(screen.getByRole("tab", { name: copy.categories }));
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
  await act(() => vi.advanceTimersByTimeAsync(499));
  expect(fetch).toHaveBeenCalledTimes(2);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(urls()[2]?.search).toBe("?q=Caf%C3%A9++%25_&offset=0&limit=25");
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  old.resolve(page([tea], 75, 25));
  await act(() => vi.advanceTimersByTimeAsync(10));
  expect(screen.getByText(copy.noMatches)).toBeVisible();
  fill("\u0301", search);
  await act(() => vi.advanceTimersByTimeAsync(600));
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
    const corrected = held();
    fetch
      .mockResolvedValueOnce(page([tea], 26, 25))
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(page([], total, 25))
      .mockReturnValueOnce(corrected.promise);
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
    const loading = blocker();
    expect(loading).toBeVisible();
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(6));
    expect(blocker()).toBe(loading);
    expect(screen.queryByText(copy.success.DELETE)).toBeNull();
    expect(screen.queryByRole("dialog", { name: copy.editTitle })).toBeNull();
    corrected.resolve(page(total ? [latest] : [], total));
    await screen.findByText(copy.success.DELETE);
    expect(blocker()).toBeNull();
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
  expect(button(copy.submit)).toBeDisabled();
  expect(screen.queryByText(copy.invalidName)).toBeNull();
  fireEvent.blur(input());
  expect(input()).toHaveAccessibleDescription(copy.invalidName);
  fill("Tea");
  expect(button(copy.submit)).toBeEnabled();
  fill("");
  expect(button(copy.submit)).toBeDisabled();
  const description = screen.getByLabelText(copy.description);
  fill("a\ud800", description);
  submitForm();
  expect(input()).toHaveFocus();
  expect(description).toHaveAccessibleDescription(copy.invalidDescription);
  fill("  ");
  expect(input()).toHaveAccessibleDescription(copy.invalidName);
  expect(keys).not.toHaveBeenCalled();
  expect(blocker()).toBeNull();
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
  expect(blocker()).toBeVisible();
  expect(screen.queryByLabelText(copy.name)).toBeNull();
  read.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.detailError);
  click(copy.retry);
  await screen.findByDisplayValue(tea.name);
  fill("Draft");
  fetch.mockResolvedValueOnce(detail(latest));
  await act(() => client.invalidateQueries({ queryKey: key }));
  expect(await screen.findAllByText(copy.conflict)).toHaveLength(2);
  expect(input()).toHaveValue("Draft");
  expect(button(copy.save)).toBeDisabled();
  expect(button(copy.remove)).toBeDisabled();
  click(copy.cancel);
  fetch.mockResolvedValueOnce(failure(404, "NOT_FOUND"));
  click("Ver Tea");
  await screen.findByText(copy.missing);
  expect(button(copy.create)).toBeDisabled();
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
    .mockResolvedValueOnce(page([latest]))
    .mockResolvedValueOnce(detail(latest));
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
  await screen.findByDisplayValue(latest.name);
  expect(button(copy.save)).toBeDisabled();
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
    const write = held();
    fetch
      .mockReturnValueOnce(write.promise)
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(page([latest], 30, phase === "initial" ? 25 : 0))
      .mockResolvedValueOnce(detail(latest));
    create();
    const loading = blocker();
    expect(loading).toBeVisible();
    // A pending debounce or background refresh can dispatch during a write.
    if (phase === "initial") click(copy.pagination.next);
    else void client.refetchQueries({ type: "active" });
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    expect(blocker()).toBe(loading);
    write.resolve(detail(tea, 201));
    await screen.findByText(copy.success.POST);
    await screen.findByText(latest.name);
    expect(fetch.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
    await act(async () =>
      old.resolve(page([tea], 30, phase === "initial" ? 25 : 0)),
    );
    expect(screen.queryByText(tea.name)).toBeNull();
    expect(urls()[2]?.href).toBe(urls()[3]?.href);
    await screen.findByDisplayValue(latest.name);
    expect(fetch).toHaveBeenCalledTimes(5);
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
    .mockResolvedValueOnce(detail(latest))
    .mockResolvedValueOnce(page([latest]));
  create();
  const loading = blocker();
  await screen.findByDisplayValue(latest.name);
  expect(blocker()).toBe(loading);
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  read.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.stale);
  await screen.findByText(copy.success.POST);
  expect(blocker()).toBeNull();
  click(copy.close);
  expect(screen.getByText(tea.name)).toBeVisible();
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  click(copy.retry);
  await screen.findByText(latest.name);
  expect(writes()).toHaveLength(1);
});

test("reopens on authoritative detail, cancels old reads and uses the latest version for each effective edit", async () => {
  const { fetch, client, writes, urls } = start();
  await screen.findByText(tea.name);
  const old = held();
  const fresh = held();
  const key = categoryDetail(client, api, id).queryKey;
  client.setQueryData(key, tea);
  const current = { ...latest, description: null, version: 8 };
  const next = { ...latest, version: 10 };
  fetch
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(detail(tea, 201))
    .mockResolvedValueOnce(page([current]))
    .mockReturnValueOnce(fresh.promise)
    .mockResolvedValueOnce(detail(latest))
    .mockResolvedValueOnce(page([next]))
    .mockResolvedValueOnce(detail(next))
    .mockResolvedValueOnce(detail(next))
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(detail({ ...next, version: 11 }));
  const obsolete = client
    .fetchQuery(categoryDetail(client, api, id))
    .catch(() => undefined);
  create("Draft");
  const loading = blocker();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  expect(urls()[4]?.pathname).toBe(base + "/" + id);
  expect(screen.queryByLabelText(copy.name)).toBeNull();
  expect(blocker()).toBe(loading);
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  fresh.resolve(detail(current));
  await screen.findByDisplayValue(latest.name);
  expect(dialog(copy.editTitle).getByText(copy.success.POST)).toBeVisible();
  expect(blocker()).toBeNull();
  old.resolve(detail());
  await obsolete;
  expect(client.getQueryData(key)).toEqual(current);
  expect(button(copy.save)).toBeDisabled();
  const original = input();
  fill(" Coffee ");
  fill("  ", screen.getByLabelText(copy.description));
  submitForm();
  expect(writes()).toHaveLength(1);
  for (const value of ["coffee", "Coffée"]) {
    fill(value);
    expect(button(copy.save)).toBeEnabled();
    fill("Coffee");
    expect(button(copy.save)).toBeDisabled();
  }
  fill("Hot", screen.getByLabelText(copy.description));
  click(copy.save);
  await screen.findByText(copy.success.PATCH);
  await waitFor(() => expect(button(copy.save)).toBeDisabled());
  expect(input()).not.toBe(original);
  expect(screen.getByLabelText(copy.description)).toHaveValue("Hot");
  fill("Second");
  click(copy.save);
  await waitFor(() => expect(client.getQueryData(key)?.version).toBe(11));
  await waitFor(() => expect(button(copy.save)).toBeDisabled());
  expect(writes().map(([, init]) => init?.method)).toEqual([
    "POST",
    "PATCH",
    "PATCH",
  ]);
  expect(
    writes().map(([, init]) => JSON.parse(String(init?.body)).expectedVersion),
  ).toEqual([undefined, 8, 10]);
  expect(
    new Set(
      writes().map(([, init]) =>
        new Headers(init?.headers).get("Idempotency-Key"),
      ),
    ).size,
  ).toBe(3);
  expect(fetch).toHaveBeenCalledTimes(11);
  expect(screen.getAllByRole("dialog")).toHaveLength(1);
  expect(screen.getAllByText(copy.success.PATCH)).toHaveLength(1);
});

test.each([404, 503])(
  "keeps a confirmed write separate from detail HTTP %i",
  async (status) => {
    const { fetch, writes } = start();
    await screen.findByText(tea.name);
    const missingList = held();
    fetch
      .mockResolvedValueOnce(detail(tea, 201))
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(
        failure(status, status === 404 ? "NOT_FOUND" : "SERVICE_UNAVAILABLE"),
      )
      .mockReturnValueOnce(
        status === 404 ? missingList.promise : Promise.resolve(detail(latest)),
      );
    create();
    const loading = blocker();
    await screen.findByText(status === 404 ? copy.missing : copy.detailError);
    if (status === 404) {
      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
      expect(blocker()).toBe(loading);
      expect(screen.queryByText(copy.success.POST)).toBeNull();
      missingList.resolve(page([]));
    }
    await screen.findByText(copy.success.POST);
    expect(blocker()).toBeNull();
    expect(dialog(copy.editTitle).getByText(copy.success.POST)).toBeVisible();
    expect(screen.queryByLabelText(copy.name)).toBeNull();
    if (status === 503) {
      expect(screen.queryByText(copy.conflict)).toBeNull();
      click(copy.retry);
      await screen.findByDisplayValue(latest.name);
    } else await screen.findByText(copy.empty);
    expect(writes()).toHaveLength(1);
  },
);

test("failed local commit retains the decoded target, retries GET only and consumes repair once", async () => {
  const spy = vi.spyOn(editor, "CategoryEditor");
  const { fetch, client, writes, urls } = start();
  await screen.findByText(tea.name);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  vi.spyOn(client, "cancelQueries").mockImplementationOnce(() => {
    throw Error("Local failure");
  });
  fetch
    .mockResolvedValueOnce(detail(latest, 201))
    .mockResolvedValueOnce(page([latest]))
    .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
    .mockResolvedValueOnce(detail(latest))
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(detail(tea));
  create();
  await screen.findByText(latest.name);
  expect(button(copy.submit)).toBeDisabled();
  const repair = spy.mock.lastCall?.[0].workflow.repairView;
  if (!repair) throw Error("Expected repair");
  fireEvent.click(
    dialog(copy.create).getByRole("button", { name: copy.finishRepair }),
  );
  await screen.findAllByText(copy.repairError);
  expect(button(copy.create)).toBeDisabled();
  expect(invalidate).toHaveBeenCalledTimes(4);
  fireEvent.click(
    dialog(copy.create).getByRole("button", { name: copy.finishRepair }),
  );
  await screen.findByDisplayValue(tea.name);
  expect(urls()[3]?.pathname).toBe(base + "/" + id);
  expect(button(copy.create)).toBeEnabled();
  await act(async () => repair());
  expect(invalidate).toHaveBeenCalledTimes(8);
  expect(writes()).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(7);
});

test.each(["cancellation", "refetch"])(
  "retires the original session during confirmed repair %s",
  async (phase) => {
    const { client, fetch, writes } = start();
    await screen.findByText(tea.name);
    const old = held();
    const original = categoryList(client, api, {}).queryKey;
    vi.spyOn(client, "cancelQueries").mockImplementationOnce(() => {
      throw Error("Local failure");
    });
    fetch
      .mockResolvedValueOnce(detail(latest, 201))
      .mockResolvedValueOnce(page([latest]));
    create();
    await screen.findByText(latest.name);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    if (phase === "cancellation")
      vi.spyOn(client, "cancelQueries").mockImplementationOnce(async () => {
        await old.promise;
      });
    else fetch.mockReturnValueOnce(old.promise);
    fireEvent.click(
      dialog(copy.create).getByRole("button", { name: copy.finishRepair }),
    );
    if (phase === "refetch")
      await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
    fetch
      .mockResolvedValueOnce(Response.json({ data: session, redirect: false }))
      .mockResolvedValueOnce(page());
    await act(() =>
      signIn(
        client,
        api,
        { email: session.user.email, password: "fixture" },
        new AbortController().signal,
      ),
    );
    await act(async () => old.resolve(detail(latest)));
    await screen.findByText(tea.name);
    expect(client.getQueryState(original)).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(writes()).toHaveLength(2); // Includes the sign-in POST.
  },
);

test.each(["cancel", "key conflict", "malformed success"])(
  "keeps unknown create blocked through filtering and a delayed matching result after %s",
  async (reason) => {
    const { fetch, writes, client } = start({ strict: true });
    await screen.findByText(tea.name);
    const keys = vi.spyOn(crypto, "randomUUID");
    const invalidate = vi.spyOn(client, "invalidateQueries");
    const otherKey = privateKey(client, ["other"]);
    client.setQueryData(otherKey, true);
    fetch.mockResolvedValueOnce(
      reason === "key conflict"
        ? failure(409, "IDEMPOTENCY_CONFLICT")
        : reason === "malformed success"
          ? detail({ ...tea, name: "a\ud800" }, 201)
          : failure(503, "SERVICE_UNAVAILABLE"),
    );
    create();
    if (reason === "key conflict") {
      await screen.findAllByText(copy.uncertain);
      click("Volver");
    } else await cancelRecovery();
    await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(4));
    expect(invalidate.mock.calls[0]?.[0]).toMatchObject({
      queryKey: privateKey(client, catalogKeys.categories),
    });
    submitForm();
    click(copy.cancel);
    expect(button(copy.create)).toBeDisabled();
    fetch.mockImplementation(async (url) =>
      String(url).endsWith("/" + id) ? detail(latest) : page([latest]),
    );
    fill("Coffee", screen.getByRole("searchbox"));
    await screen.findByText(latest.name);
    click("Ver Coffee");
    await screen.findByRole("dialog", { name: copy.viewTitle });
    await dialog(copy.viewTitle).findByDisplayValue(latest.name);
    expect(input()).toHaveAttribute("readonly");
    expect(document.querySelector("form")).toBeNull();
    click(copy.close);
    expect(screen.getByText(copy.uncertain)).toBeVisible();
    expect(button(copy.create)).toBeDisabled();
    expect(invalidate).toHaveBeenCalledTimes(4);
    expect(client.getQueryState(otherKey)?.isInvalidated).toBe(false);
    expect(screen.queryByText(copy.success.POST)).toBeNull();
    expect(writes()).toHaveLength(1);
    expect(keys).toHaveBeenCalledTimes(1);
  },
);

test.each(["PATCH", "DELETE"] as const)(
  "newer or missing detail cannot settle %s after an ambiguous retry",
  async (method) => {
    const { fetch, writes, client } = start();
    await screen.findByText(tea.name);
    const invalidate = vi.spyOn(client, "invalidateQueries");
    fetch
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
      .mockResolvedValueOnce(failure(409, "VERSION_CONFLICT"))
      .mockResolvedValueOnce(page())
      .mockResolvedValueOnce(detail());
    await edit();
    if (method === "PATCH") {
      fill("Draft");
      click(copy.save);
    } else confirmDelete();
    await screen.findByText("Intentar de nuevo");
    click("Intentar de nuevo");
    await screen.findAllByText(copy.uncertain);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(6));
    click("Volver");
    click(copy.cancel);
    fetch
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: "NOT_FOUND", message: "untrusted", requestId: id } },
          { status: 404, headers: { "X-Request-Id": other } },
        ),
      )
      .mockResolvedValueOnce(
        method === "DELETE" ? failure(404, "NOT_FOUND") : detail(latest),
      );
    click("Ver Tea");
    await screen.findByText(copy.detailError);
    click(copy.retry);
    if (method === "DELETE") await screen.findByText(copy.missing);
    else await screen.findByDisplayValue(latest.name);
    click(copy.close);
    expect(screen.getByText(copy.uncertain)).toBeVisible();
    expect(screen.queryByText(copy.conflict)).toBeNull();
    expect(button(copy.create)).toBeDisabled();
    expect(screen.queryByText(copy.success[method])).toBeNull();
    expect(invalidate).toHaveBeenCalledTimes(4);
    const requests = writes();
    expect(requests).toHaveLength(2);
    expect(requests[0]?.[0]).toEqual(requests[1]?.[0]);
    expect(requests[0]?.[1]?.headers).toEqual(requests[1]?.[1]?.headers);
    expect(requests[0]?.[1]?.body).toEqual(requests[1]?.[1]?.body);
  },
);

test.each(["VERSION_CONFLICT", "CATALOG_CONFLICT", "NOT_FOUND"])(
  "pins draft and sticky warning after definitive %s",
  async (code) => {
    const { fetch, writes } = start();
    await screen.findByText(tea.name);
    fetch
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(failure(code === "NOT_FOUND" ? 404 : 409, code))
      .mockResolvedValueOnce(page([latest]))
      .mockResolvedValueOnce(detail(latest))
      .mockResolvedValueOnce(detail(latest));
    await edit();
    fill("Draft");
    click(copy.save);
    await screen.findByText(latest.name);
    expect(screen.getAllByText(copy.conflict)).toHaveLength(2);
    expect(input()).toHaveValue("Draft");
    expect(button(copy.save)).toBeDisabled();
    expect(button(copy.remove)).toBeDisabled();
    submitForm();
    expect(screen.queryByText("Revisar datos")).toBeNull();
    click(copy.close);
    expect(screen.getByText(copy.conflict)).toBeVisible();
    click("Ver Coffee");
    await screen.findByRole("dialog", { name: copy.viewTitle });
    await dialog(copy.viewTitle).findByDisplayValue(latest.name);
    expect(screen.queryByRole("button", { name: copy.save })).toBeNull();
    expect(button(copy.create)).toBeDisabled();
    expect(writes()).toHaveLength(1);
  },
);

test.each(["changed", "missing"])(
  "blocks an open delete confirmation when background detail is %s",
  async (kind) => {
    const { fetch, client, writes } = start();
    await screen.findByText(tea.name);
    fetch
      .mockResolvedValueOnce(detail())
      .mockResolvedValueOnce(
        kind === "missing" ? failure(404, "NOT_FOUND") : detail(latest),
      );
    await edit();
    fill("Draft");
    click(copy.remove);
    const old = dialog(copy.confirm).getByRole("button", { name: copy.remove });
    await act(() =>
      client.invalidateQueries({
        queryKey: categoryDetail(client, api, id).queryKey,
      }),
    );
    await screen.findAllByText(copy.conflict);
    expect(old).not.toBeInTheDocument();
    fireEvent.click(old);
    fireEvent.click(
      dialog(copy.confirm).getByRole("button", { name: copy.cancel }),
    );
    expect(input()).toHaveValue("Draft");
    expect(button(copy.remove)).toBeDisabled();
    click(copy.close);
    expect(button(copy.create)).toBeDisabled();
    expect(writes()).toHaveLength(0);
  },
);

test("user retries a fresh detail without exposing a form or accepting writes", async () => {
  const spy = vi.spyOn(editor, "CategoryEditor");
  const { fetch, client, writes } = start({ role: "user" });
  await screen.findByText(tea.name);
  client.setQueryData(categoryDetail(client, api, id).queryKey, tea);
  fetch
    .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
    .mockResolvedValueOnce(detail(latest));
  click("Ver Tea");
  await screen.findByText(copy.detailError);
  expect(screen.queryByLabelText(copy.name)).toBeNull();
  click(copy.retry);
  await screen.findByDisplayValue(latest.name);
  expect(input()).toHaveAttribute("readonly");
  expect(screen.getByLabelText(copy.description)).toHaveAttribute("readonly");
  expect(dialog(copy.viewTitle).getByText("Productos · 3")).toBeVisible();
  expect(dialog(copy.viewTitle).getAllByRole("button")).toHaveLength(1);
  const workflow = spy.mock.lastCall?.[0].workflow;
  if (!workflow) throw Error("Expected view");
  workflow.submit({
    method: "PATCH",
    id,
    expectedVersion: 5,
    name: "Denied",
    description: null,
  });
  workflow.submit({
    method: "DELETE",
    id,
    expectedVersion: 5,
    name: latest.name,
  });
  expect(document.querySelector("form")).toBeNull();
  click(copy.close);
  expect(writes()).toHaveLength(0);
});

test("expiry leaves a persistent obligation and refreshes once even after alert dismissal", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  fetch.mockResolvedValueOnce(
    new Response(null, { status: 503, headers: { "Retry-After": "86400" } }),
  );
  create();
  await screen.findAllByText(copy.uncertain);
  click("Volver");
  click(copy.cancel);
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(button(copy.create)).toBeDisabled();
  expect(writes()).toHaveLength(1);
});

test.each(["pending", "recovery", "inspection", "refresh", "detail"])(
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
      await waitFor(() => expect(client.cancelQueries).toHaveBeenCalled());
      expect(blocker()).toBeVisible();
      expect(screen.queryByText(copy.success.POST)).toBeNull();
    } else if (phase === "pending") {
      fetch.mockReturnValueOnce(old.promise);
      create();
    } else {
      fetch.mockRejectedValueOnce(new Error("offline"));
      create();
      await screen.findByText("Intentar de nuevo");
      if (phase === "inspection") {
        await cancelRecovery();
        await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
        click(copy.cancel);
        fetch.mockReturnValueOnce(old.promise);
        click("Ver Tea");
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
  const { client, fetch } = start({
    first: page([tea, { ...latest, id: other }]),
  });
  await screen.findByText(tea.name);
  const old = held();
  fetch
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(detail({ ...latest, id: other }));
  click("Editar Tea");
  expect(blocker()).toBeVisible();
  await act(() =>
    client.cancelQueries({
      queryKey: categoryDetail(client, api, id).queryKey,
    }),
  );
  await screen.findByText(copy.detailError);
  await idle();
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
  fireEvent.click(screen.getByRole("tab", { name: copy.categories }));
  expect(button(copy.create)).toBeDisabled();
  fresh.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.stale);
  expect(button(copy.create)).toBeDisabled();
  click(copy.retry);
  await waitFor(() => expect(button(copy.create)).toBeEnabled());
});

test("blocks stale editor callbacks throughout delayed post-save cancellation", async () => {
  const spy = vi.spyOn(editor, "CategoryEditor");
  const { client, fetch, urls, writes } = start();
  await screen.findByText(tea.name);
  const gate = held();
  const cancel = client.cancelQueries.bind(client);
  vi.spyOn(client, "cancelQueries").mockImplementationOnce(async (filters) => {
    await cancel(filters);
    await gate.promise;
  });
  fetch
    .mockResolvedValueOnce(detail({ ...latest, id: other }, 201))
    .mockResolvedValueOnce(page())
    .mockResolvedValueOnce(detail({ ...latest, id: other }));
  click(copy.create);
  fill("Draft");
  const previous = spy.mock.lastCall?.[0].workflow;
  click(copy.submit);
  const loading = blocker();
  await waitFor(() => expect(client.cancelQueries).toHaveBeenCalled());
  act(() => previous?.close());
  click("Editar Tea");
  expect(blocker()).toBe(loading);
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  await act(async () => gate.resolve(page()));
  await screen.findByDisplayValue(latest.name);
  expect(urls().at(-1)?.pathname).toBe(base + "/" + other);
  expect(blocker()).toBeNull();
  expect(writes()).toHaveLength(1);
});

test("a transient detail error and a changed count alone never replace or lock the draft", async () => {
  const { fetch, client, writes } = start();
  await screen.findByText(tea.name);
  fetch
    .mockResolvedValueOnce(detail())
    .mockResolvedValueOnce(failure(503, "SERVICE_UNAVAILABLE"))
    .mockResolvedValueOnce(detail({ ...tea, productCount: 9 }));
  await edit();
  fill("Draft");
  await act(() =>
    client.invalidateQueries({
      queryKey: categoryDetail(client, api, id).queryKey,
    }),
  );
  await screen.findByText(copy.detailError);
  expect(button(copy.save)).toBeDisabled();
  expect(button(copy.remove)).toBeDisabled();
  submitForm();
  expect(writes()).toHaveLength(0);
  click(copy.retry);
  await waitFor(() => expect(button(copy.save)).toBeEnabled());
  expect(input()).toHaveValue("Draft");
  expect(screen.queryByText(copy.conflict)).toBeNull();
});

test("a confirmed delete with a local exception verifies the list without repeating the write", async () => {
  const { fetch, client, writes, urls } = start();
  await screen.findByText(tea.name);
  fetch
    .mockResolvedValueOnce(detail())
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(failure(404, "NOT_FOUND"))
    .mockResolvedValueOnce(page([]))
    .mockResolvedValueOnce(page([]));
  await edit();
  const invalidate = vi.spyOn(client, "invalidateQueries");
  vi.spyOn(client, "cancelQueries").mockImplementationOnce(() => {
    throw Error("Local failure");
  });
  confirmDelete();
  await screen.findByText(copy.missing);
  expect(screen.getAllByText(copy.repair)).toHaveLength(2);
  expect(button(copy.create)).toBeDisabled();
  click(copy.close);
  click(copy.finishRepair);
  await screen.findByText(copy.success.DELETE);
  await waitFor(() => expect(invalidate).toHaveBeenCalledTimes(8));
  expect(
    urls()
      .slice(5)
      .map((url) => url.pathname),
  ).toEqual([base, base]);
  expect(writes()).toHaveLength(1);
  expect(button(copy.create)).toBeEnabled();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a confirmed PATCH cancels an in-flight detail and ignores its late response", async () => {
  const { fetch, client, writes, urls } = start();
  await screen.findByText(tea.name);
  const write = held(),
    old = held();
  fetch
    .mockResolvedValueOnce(detail())
    .mockReturnValueOnce(write.promise)
    .mockReturnValueOnce(old.promise)
    .mockResolvedValueOnce(page([latest]))
    .mockResolvedValueOnce(detail(latest));
  await edit();
  fill("Draft");
  click(copy.save);
  const key = categoryDetail(client, api, id).queryKey;
  void client.refetchQueries({ queryKey: key });
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(4));
  write.resolve(detail(tea));
  await screen.findByDisplayValue(latest.name);
  expect(fetch.mock.calls[3]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => old.resolve(detail()));
  expect(client.getQueryData(key)).toEqual(latest);
  expect(input()).toHaveValue(latest.name);
  expect(button(copy.save)).toBeDisabled();
  expect(
    urls()
      .slice(4)
      .map((url) => url.pathname),
  ).toEqual([base, base + "/" + id]);
  expect(writes()).toHaveLength(1);
});

test("blocks only the dispatched visible query and releases on timeout, retry and cancellation", async () => {
  vi.useFakeTimers();
  const first = held();
  const { fetch, client, writes } = start({ first: first.promise });
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  expect(blocker()).toBeVisible();
  expect(screen.getAllByRole("status")).toHaveLength(1);
  await advance(15_010);
  expect(blocker()).toBeNull();
  expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(true);
  const retry = held();
  fetch.mockReturnValueOnce(retry.promise);
  click(copy.retry);
  await advance(10);
  expect(blocker()).toBeVisible();
  retry.resolve(page());
  await advance(10);
  expect(blocker()).toBeNull();
  const hidden = held();
  const background = [
    categoryList(client, api, { q: "hidden" }).queryKey,
    categoryDetail(client, api, other).queryKey,
    sessionKey,
    privateKey(client, ["unrelated"]),
  ].map((queryKey) =>
    client
      .fetchQuery({ queryKey, queryFn: () => hidden.promise })
      .catch(() => undefined),
  );
  await advance(10);
  expect(blocker()).toBeNull();
  const search = screen.getByRole("searchbox");
  fill("Tea", search);
  fetch.mockReturnValueOnce(held().promise);
  await advance(499);
  expect(blocker()).toBeNull();
  expect(screen.queryByRole("status")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
  await advance(1);
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(blocker()).toBeVisible();
  await act(() =>
    client.cancelQueries({
      queryKey: categoryList(client, api, { q: "Tea" }).queryKey,
    }),
  );
  await advance(10);
  expect(blocker()).toBeNull();
  expect(button(copy.retry)).toBeVisible();
  expect(fetch.mock.calls[2]?.[1]?.signal?.aborted).toBe(true);
  await client.cancelQueries();
  hidden.resolve(page());
  first.resolve(page([latest]));
  await Promise.all(background);
  await advance(10);
  expect(screen.queryByText(latest.name)).toBeNull();
  expect(writes()).toHaveLength(0);
});

test("keeps confirmation open on refused admission and retires obsolete delete callbacks", async () => {
  const alerts = vi.spyOn(design, "Alert");
  const { client, fetch, writes, urls } = start();
  await screen.findByText(tea.name);
  fetch.mockResolvedValueOnce(detail());
  await edit();
  fill("Unsaved");
  click(copy.remove);
  const action = () => {
    const target = alerts.mock.lastCall?.[0].action;
    if (target?.label !== copy.remove) throw Error("Missing delete action");
    return target.onClick;
  };
  const dismissed = action();
  fireEvent.click(
    dialog(copy.confirm).getByRole("button", { name: copy.cancel }),
  );
  click(copy.remove);
  expect(fetch).toHaveBeenCalledTimes(2);
  const beforeRead = action();
  act(dismissed);
  expect(writes()).toHaveLength(0);
  const queryKey = categoryDetail(client, api, id).queryKey;
  // Query state changes synchronously, before the observer notifies React.
  act(() => {
    void client.invalidateQueries({ queryKey, refetchType: "none" });
    beforeRead();
  });
  expect(
    dialog(copy.confirm).getByText(copy.confirmText(tea.name), {
      exact: false,
    }),
  ).toBeVisible();
  const retry = await dialog(copy.confirm).findByRole("button", {
    name: copy.retry,
  });
  expect(blocker()).toBeNull();
  expect(
    dialog(copy.confirm).queryByRole("button", { name: copy.remove }),
  ).toBeNull();
  const pending = held();
  fetch
    .mockReturnValueOnce(pending.promise)
    .mockResolvedValueOnce(detail({ ...tea, productCount: 0 }));
  fireEvent.click(retry);
  await waitFor(() => expect(blocker()).toBeVisible());
  act(beforeRead);
  expect(writes()).toHaveLength(0);
  pending.resolve(failure(503, "SERVICE_UNAVAILABLE"));
  await idle();
  expect(
    dialog(copy.confirm).getByText(copy.detailError, { exact: false }),
  ).toBeVisible();
  fireEvent.click(
    dialog(copy.confirm).getByRole("button", { name: copy.retry }),
  );
  await dialog(copy.confirm).findByRole("button", { name: copy.remove });
  expect(input()).toHaveValue("Unsaved");
  act(beforeRead);
  expect(writes()).toHaveLength(0);
  const admitted = action();
  const response = held();
  fetch.mockReturnValueOnce(response.promise).mockResolvedValueOnce(page([]));
  act(() => {
    admitted();
    admitted();
  });
  expect(screen.queryByRole("dialog", { name: copy.confirm })).toBeNull();
  expect(blocker()).toBeVisible();
  expect(urls().at(-1)?.href).toBe(
    "https://api.example.com" + base + "/" + id + "?expectedVersion=4",
  );
  response.resolve(new Response(null, { status: 204 }));
  await screen.findByText(copy.success.DELETE);
  act(admitted);
  expect(writes()).toHaveLength(1);
});

test("blocks focus refetches above confirmation and restores the same target after reconnect", async () => {
  const { client, fetch, writes } = start();
  await screen.findByText(tea.name);
  fetch.mockResolvedValueOnce(detail());
  await edit();
  click(copy.remove);
  const list = held(),
    item = held();
  fetch.mockReturnValueOnce(list.promise).mockReturnValueOnce(item.promise);
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() => expect(blocker()).toBeVisible());
  const loading = blocker();
  expect(screen.getAllByRole("status")).toHaveLength(1);
  expect(
    dialog(copy.confirm).queryByRole("button", { name: copy.remove }),
  ).toBeNull();
  list.resolve(page([latest]));
  await screen.findByText(latest.name);
  expect(blocker()).toBe(loading);
  item.resolve(detail());
  await idle();
  expect(
    dialog(copy.confirm).getByRole("button", { name: copy.remove }),
  ).toBeEnabled();
  act(() => onlineManager.setOnline(false));
  await act(() =>
    client.invalidateQueries({
      queryKey: categoryDetail(client, api, id).queryKey,
    }),
  );
  await dialog(copy.confirm).findByText(copy.offline, { exact: false });
  expect(blocker()).toBeNull();
  expect(
    dialog(copy.confirm).queryByRole("button", { name: copy.remove }),
  ).toBeNull();
  const resumed = held();
  fetch.mockImplementation(async (url) =>
    String(url).endsWith(id) ? resumed.promise : page(),
  );
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(blocker()).toBeVisible());
  resumed.resolve(detail());
  await idle();
  expect(
    dialog(copy.confirm).getByRole("button", { name: copy.remove }),
  ).toBeEnabled();
  expect(writes()).toHaveLength(0);
});

test("releases a confirmed save offline and blocks again until both resumed GETs settle", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  const post = held();
  fetch.mockReturnValueOnce(post.promise);
  create();
  act(() => onlineManager.setOnline(false));
  post.resolve(detail(tea, 201));
  await screen.findByText(copy.success.POST);
  expect(blocker()).toBeNull();
  expect(screen.getAllByText(copy.offline)).toHaveLength(2);
  expect(screen.queryByLabelText(copy.name)).toBeNull();
  const list = held(),
    fresh = held();
  fetch.mockImplementation(async (url) =>
    String(url).endsWith(id) ? fresh.promise : list.promise,
  );
  act(() => onlineManager.setOnline(true));
  await waitFor(() => expect(blocker()).toBeVisible());
  const loading = blocker();
  list.resolve(page([latest]));
  await screen.findByText(latest.name);
  expect(blocker()).toBe(loading);
  fresh.resolve(detail(latest));
  await screen.findByDisplayValue(latest.name);
  expect(blocker()).toBeNull();
  expect(writes()).toHaveLength(1);
});

test("bounds stalled cancellation and allows only GET repair, including an offline attempt", async () => {
  const { client, fetch, writes } = start();
  await screen.findByText(tea.name);
  vi.useFakeTimers();
  const gate = held();
  vi.spyOn(client, "cancelQueries").mockImplementationOnce(async () => {
    await gate.promise;
  });
  fetch.mockResolvedValueOnce(detail(tea, 201));
  create();
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await advance(10);
  expect(blocker()).toBeVisible();
  await advance(15000);
  expect(blocker()).toBeNull();
  expect(screen.getByText(copy.repair)).toBeVisible();
  expect(button(copy.create)).toBeDisabled();
  act(() => onlineManager.setOnline(false));
  click(copy.finishRepair);
  await advance(10);
  expect(blocker()).toBeNull();
  expect(screen.getByText(copy.repairError)).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
  gate.resolve(page());
  act(() => onlineManager.setOnline(true));
  await advance(10);
  const verification = held(),
    authoritative = held();
  fetch
    .mockReturnValueOnce(verification.promise)
    .mockResolvedValueOnce(page([latest]))
    .mockReturnValueOnce(authoritative.promise);
  click(copy.finishRepair);
  await advance(10);
  const loading = blocker();
  expect(loading).toBeVisible();
  verification.resolve(detail(tea));
  await advance(10);
  expect(blocker()).toBe(loading);
  expect(screen.queryByRole("dialog", { name: copy.editTitle })).toBeNull();
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  authoritative.resolve(detail(latest));
  await advance(10);
  expect(blocker()).toBeNull();
  expect(input()).toHaveValue(latest.name);
  expect(screen.getAllByText(copy.success.POST)).toHaveLength(1);
  expect(writes()).toHaveLength(1);
});

test("counts exactly 4500 visible milliseconds after the last read and cleans up on retirement", async () => {
  const { fetch, client, view } = start();
  await screen.findByText(tea.name);
  vi.useFakeTimers();
  const fresh = held();
  fetch
    .mockResolvedValueOnce(detail(tea, 201))
    .mockResolvedValueOnce(page())
    .mockReturnValueOnce(fresh.promise);
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  create();
  await advance(10);
  await advance(5500);
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  await act(async () => fresh.resolve(detail(tea)));
  await advance(0);
  expect(blocker()).toBeNull();
  expect(screen.getAllByText(copy.success.POST)).toHaveLength(1);
  await advance(2000);
  click(copy.remove);
  await advance(5000);
  fireEvent.click(
    dialog(copy.confirm).getByRole("button", { name: copy.cancel }),
  );
  await advance(2499);
  expect(screen.getByText(copy.success.POST)).toBeVisible();
  await advance(1);
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  fetch
    .mockResolvedValueOnce(detail(latest))
    .mockResolvedValueOnce(page([latest]))
    .mockResolvedValueOnce(detail(latest));
  fill("Coffee");
  click(copy.save);
  await advance(10);
  await advance(10);
  expect(screen.getByText(copy.success.PATCH)).toBeVisible();
  fetch.mockResolvedValueOnce(Response.json({ success: true }));
  await act(() => signOut(client, api, new AbortController().signal));
  expect(screen.queryByText(copy.success.PATCH)).toBeNull();
  expect(document.querySelector(".category-toast")).toBeNull();
  view.unmount();
  await advance(5000);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("capacity keeps the original category editor and only acknowledges the definitive rejection", async () => {
  const { fetch, writes } = start();
  await screen.findByText(tea.name);
  await idle();
  fetch.mockResolvedValueOnce(failure(422, "MENU_CAPACITY_EXCEEDED"));
  create("Full");
  const field = input();
  const alert = within(
    await screen.findByRole("dialog", { name: "Capacidad máxima del menú" }),
  );
  expect(alert.getByText(/Eliminá una categoría/)).toBeVisible();
  expect(alert.getAllByRole("button").map((b) => b.textContent)).toEqual([
    "",
    "OK",
  ]);
  expect(blocker()).toBeNull();
  expect(screen.queryByRole("alert")).toBeNull();
  click("OK");
  expect(input()).toBe(field);
  expect(input()).toHaveValue("Full");
  expect(writes()).toHaveLength(1);
});
