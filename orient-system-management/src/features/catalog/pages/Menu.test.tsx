import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, test, vi } from "vitest";
import { privateKey, sessionKey, signOut } from "../../auth";
import { ApiClientContext } from "../../../shared/api/context";
import { createApiClient } from "../../../shared/api/client";
import { CatalogPage } from "./CatalogPage";
import { catalogCopy as common } from "../copy";
import { productCopy as product } from "../productCopy";
import { menuCopy as copy } from "../menuCopy";
import { catalogKeys } from "../queries/keys";
import * as panels from "../components/MenuPanel";

const origin = "https://api.example.com";
const api = createApiClient({ apiBaseUrl: origin });
const path = origin + "/api/v1/admin/menu";
const time = "2026-12-01T00:00:00Z";
const base = {
  version: 1,
  createdAt: time,
  lastUpdatedAt: time,
  sortOrder: 100,
  description: null,
};
const group = {
  ...base,
  id: crypto.randomUUID(),
  name: "Drinks",
  productCount: 8,
};
const empty = {
  ...group,
  id: crypto.randomUUID(),
  sortOrder: 200,
  name: "Empty",
  productCount: 0,
};
const tea = {
  ...base,
  id: crypto.randomUUID(),
  name: "Té",
  subtitle: "Hot",
  categoryId: group.id,
  categoryName: group.name,
  menu: { isEnabled: true, isAvailable: true },
  salePrice: 0,
  purchasePrice: 40,
  inventory: null,
  stockStatus: "not_tracked",
  imageKey: null,
  imageUrl: null,
};
const water = {
  ...tea,
  id: crypto.randomUUID(),
  name: "Water",
  sortOrder: 200,
};
const loose = {
  ...tea,
  id: crypto.randomUUID(),
  name: "Other",
  categoryId: null,
  categoryName: null,
};
const data = {
  orderVersion: 7,
  categories: [group, empty],
  products: [tea, water, loose],
};
const snapshot = (change: object = {}) =>
  Response.json({ data: { ...data, ...change } });
const receipt = () => Response.json({ data: { orderVersion: 8 } });
const fail = (status: number, code: string) =>
  Response.json(
    { error: { code, requestId: group.id, message: "Failure" } },
    { status },
  );
const button = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(button(name));
const loader = () => document.querySelector("[data-ui=loading-modal]");
const idle = () => waitFor(() => expect(loader()).toBeNull());
function held() {
  let resolve!: (value: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
function start(
  first = snapshot(),
  role: "admin" | "owner" | "user" = "admin",
  strict = false,
) {
  const client = new QueryClient();
  client.setQueryData(sessionKey, {
    status: "verified",
    session: {
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      user: { id: group.id, role },
    },
  });
  const fetch = vi
    .fn<typeof globalThis.fetch>()
    .mockResolvedValueOnce(first)
    .mockImplementation(async () => snapshot());
  if (strict) fetch.mockResolvedValueOnce(first.clone());
  const panel = vi.spyOn(panels, "MenuPanel");
  vi.stubGlobal("fetch", fetch);
  render(
    <QueryClientProvider client={client}>
      <ApiClientContext value={api}>
        <CatalogPage role={role} />
      </ApiClientContext>
    </QueryClientProvider>,
    { reactStrictMode: strict },
  );
  return {
    client,
    fetch,
    workflow: () => panel.mock.lastCall?.[0].workflow,
    key: privateKey(client, catalogKeys.menu),
  };
}
async function order() {
  await screen.findByText("Té");
  await idle();
  click(copy.start);
  click("Bajar Té");
}
test("opens a single private snapshot, filters locally, restores disclosures and locally cancels full moves", async () => {
  const { client, fetch, key, workflow } = start(snapshot(), "owner");
  await screen.findByText("Té");
  await idle();
  expect(screen.getByRole("tab", { selected: true })).toHaveTextContent(
    common.menu,
  );
  expect(client.getQueryCache().findAll({ type: "active" })).toHaveLength(1);
  expect(String(fetch.mock.calls[0]?.[0])).toBe(path);
  expect(screen.getByText(copy.emptyGroup)).toBeVisible();
  expect(button(product.uncategorized)).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  click(product.uncategorized);
  const search = screen.getByRole("searchbox");
  vi.useFakeTimers();
  fireEvent.change(search, { target: { value: "TE" } });
  await act(() => vi.advanceTimersByTimeAsync(499));
  expect(screen.getByText("Other")).toBeVisible();
  await act(() => vi.advanceTimersByTimeAsync(1));
  vi.useRealTimers();
  expect(screen.getByText("2 productos")).toBeVisible();
  expect(screen.queryByText("Other")).toBeNull();
  const before = workflow();
  click(copy.start);
  expect(screen.getByRole("tab", { name: common.categories })).toBeDisabled();
  expect(
    before?.admitProduct({
      id: tea.id,
      expectedVersion: 1,
      oldKey: null,
      method: "PATCH",
      inline: true,
      changes: { menu: { isAvailable: false } },
    }),
  ).toBe(false);
  before?.open(document.body);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByText("Reordenar Sin categoría")).toBeNull();
  click("Subir Empty");
  click("Bajar Té");
  expect(button("Reordenar Té")).toHaveFocus();
  expect(button("Bajar Té")).toBeDisabled();
  expect(client.getQueryData(key)).toEqual(data);
  click(common.cancel);
  expect(screen.getByRole("searchbox")).toHaveValue("TE");
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  expect(screen.getByText("Other")).toBeVisible();
  click(copy.start);
  click("Bajar Té");
  click("Subir Té");
  click(copy.finish);
  expect(fetch).toHaveBeenCalledTimes(1);
});
test("failed menu allows both ordinary lists and read-only viewers inspect a fresh detail", async () => {
  const { fetch } = start(fail(503, "SERVICE_UNAVAILABLE"), "user");
  await screen.findByText(copy.error);
  for (const name of [common.allProducts, common.categories]) {
    for (const limit of name === common.categories ? [25] : [25, 50])
      fetch.mockResolvedValueOnce(
        Response.json({ data: [], pagination: { limit, offset: 0, total: 0 } }),
      );
    fireEvent.click(screen.getByRole("tab", { name }));
    await screen.findByText(
      name === common.categories ? common.empty : product.empty,
    );
  }
  fireEvent.click(screen.getByRole("tab", { name: common.menu }));
  await screen.findByText("Té");
  await idle();
  expect(screen.queryByText(copy.start)).toBeNull();
  expect(screen.queryByText(product.create)).toBeNull();
  expect(
    screen.getByRole("switch", { name: product.toggle("Té") }),
  ).toBeDisabled();
  fetch.mockResolvedValueOnce(
    Response.json({ data: { ...tea, name: "Fresh tea" } }),
  );
  click("Ver Té");
  expect(await screen.findByDisplayValue("Fresh tea")).toHaveAttribute(
    "readonly",
  );
  expect(document.querySelector("form")).toBeNull();
});
test("a single blocker spans the exact full PATCH and authoritative read, with only GET retry on read failure", async () => {
  const { client, fetch } = start();
  await order();
  click("Bajar Drinks");
  const write = held(),
    read = held();
  const cancel = vi.spyOn(client, "cancelQueries"),
    invalidate = vi.spyOn(client, "invalidateQueries");
  fetch.mockReturnValueOnce(write.promise).mockReturnValueOnce(read.promise);
  click(copy.finish);
  const blocker = loader();
  expect(blocker).not.toBeNull();
  click(copy.finish);
  expect(fetch).toHaveBeenCalledTimes(2);
  const [url, request] = fetch.mock.calls[1] ?? [];
  expect(String(url)).toBe(path + "/order");
  expect(request?.method).toBe("PATCH");
  expect(JSON.parse(String(request?.body))).toEqual({
    expectedOrderVersion: 7,
    categories: [
      { categoryId: empty.id, productIds: [] },
      { categoryId: group.id, productIds: [water.id, tea.id] },
      { categoryId: null, productIds: [loose.id] },
    ],
  });
  write.resolve(receipt());
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(loader()).toBe(blocker);
  expect(screen.queryByText(copy.success)).toBeNull();
  expect(cancel.mock.invocationCallOrder.at(-1)).toBeLessThan(
    invalidate.mock.invocationCallOrder[0] ?? 0,
  );
  expect(invalidate.mock.calls.map(([filter]) => filter?.queryKey)).toEqual(
    [catalogKeys.products, catalogKeys.categories, catalogKeys.menu].map((k) =>
      privateKey(client, k),
    ),
  );
  read.resolve(fail(503, "SERVICE_UNAVAILABLE"));
  await screen.findByText(copy.success);
  expect(button(copy.start)).toBeDisabled();
  click(common.retry);
  await waitFor(() => expect(button(copy.start)).toBeEnabled());
  expect(fetch.mock.calls.map(([, r]) => r?.method)).toEqual([
    "GET",
    "PATCH",
    "GET",
    "GET",
  ]);
});
test.each(["network", "503", "malformed"])(
  "replays the same immutable order after %s and shows newer authoritative state",
  async (kind) => {
    const { fetch } = start();
    await order();
    if (kind === "network") fetch.mockRejectedValueOnce(Error());
    else
      fetch.mockResolvedValueOnce(
        kind === "503"
          ? fail(503, "SERVICE_UNAVAILABLE")
          : Response.json({ data: { orderVersion: 7 } }),
      );
    fetch.mockResolvedValueOnce(receipt()).mockResolvedValueOnce(
      snapshot({
        orderVersion: 10,
        products: [{ ...tea, name: "Authoritative" }],
      }),
    );
    click(copy.finish);
    await screen.findByText("Intentar de nuevo");
    expect(fetch).toHaveBeenCalledTimes(2);
    click("Intentar de nuevo");
    await screen.findByText("Authoritative");
    await screen.findByText(copy.success);
    const writes = fetch.mock.calls
      .slice(1, 3)
      .map(([, init]) => [
        init?.body,
        new Headers(init?.headers).get("Idempotency-Key"),
      ]);
    expect(writes[0]?.[1]).toBeTruthy();
    expect(writes[0]).toEqual(writes[1]);
    expect(fetch).toHaveBeenCalledTimes(4);
  },
);
test.each(["VERSION_CONFLICT", "CATALOG_CONFLICT", "cancelled"])(
  "retains review and blocks other writes after %s",
  async (kind) => {
    const { fetch } = start();
    await order();
    const unknown = kind === "cancelled";
    fetch.mockResolvedValueOnce(
      unknown ? fail(503, "SERVICE_UNAVAILABLE") : fail(409, kind),
    );
    click(copy.finish);
    if (unknown)
      fireEvent.click(
        within(
          await screen.findByRole("dialog", {
            name: "No pudimos confirmar el resultado.",
          }),
        ).getByText(common.cancel),
      );
    await screen.findByText(unknown ? common.uncertain : common.conflict);
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
    await idle();
    expect(button(copy.finish)).toBeDisabled();
    expect(button("Subir Té")).toBeDisabled();
    click(common.cancel);
    expect(button(product.create)).toBeDisabled();
    fireEvent.click(screen.getByRole("tab", { name: common.categories }));
    expect(button(common.create)).toBeDisabled();
    expect(screen.queryByText(copy.success)).toBeNull();
  },
);
test("nonstructural edits keep the base while observed membership drift prevents stale submission", async () => {
  const { client, key, fetch, workflow } = start();
  await order();
  act(() =>
    client.setQueryData(key, {
      ...data,
      products: [{ ...tea, version: 2 }, water, loose],
    }),
  );
  await idle();
  expect(button(copy.finish)).toBeEnabled();
  const old = workflow();
  act(() => client.setQueryData(key, { ...data, products: [water, loose] }));
  old?.saveOrder();
  await screen.findByText(common.conflict);
  expect(button(copy.finish)).toBeDisabled();
  expect(button("Subir Té")).toBeDisabled();
  expect(fetch).toHaveBeenCalledOnce();
});
test("session retirement aborts a submitted draft and suppresses late success and refresh", async () => {
  const { client, fetch, key } = start();
  await order();
  const delayed = held();
  fetch
    .mockReturnValueOnce(delayed.promise)
    .mockResolvedValueOnce(Response.json({ success: true }));
  click(copy.finish);
  await act(() => signOut(client, api, new AbortController().signal));
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  await act(async () => delayed.resolve(receipt()));
  expect(client.getQueryState(key)).toBeUndefined();
  expect(screen.queryByText(copy.success)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("only a current, expanded menu row can change availability and the next GET owns the result", async () => {
  const { workflow, fetch } = start();
  await screen.findByText("Té");
  await idle();
  const old = workflow();
  click(group.name);
  expect(
    old?.admitProduct({
      inline: true,
      method: "PATCH",
      expectedVersion: 1,
      id: tea.id,
      oldKey: null,
      changes: { menu: { isAvailable: false } },
    }),
  ).toBe(false);
  click(group.name);
  const next = {
    ...tea,
    version: 2,
    menu: { isEnabled: true, isAvailable: false },
  };
  fetch
    .mockResolvedValueOnce(Response.json({ data: next }))
    .mockResolvedValueOnce(snapshot({ products: [next, water, loose] }));
  fireEvent.click(
    screen.getByRole("switch", { name: product.toggle(tea.name) }),
  );
  await screen.findByText(product.toggled);
  await idle();
  expect(
    screen.getByRole("switch", { name: product.toggle(tea.name) }),
  ).not.toBeChecked();
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    path,
    origin + "/api/v1/admin/products/" + tea.id,
    path,
  ]);
  expect(JSON.parse(String(fetch.mock.calls[1]?.[1]?.body))).toEqual({
    expectedVersion: 1,
    menu: { isAvailable: false },
  });
});
test("removing a product from menu reopens the fresh editor even when the product disappears", async () => {
  const { fetch } = start();
  await screen.findByText("Té");
  await idle();
  const outside = {
    ...tea,
    version: 2,
    menu: { isEnabled: false, isAvailable: true },
  };
  fetch
    .mockResolvedValueOnce(Response.json({ data: tea }))
    .mockResolvedValueOnce(Response.json({ data: outside }))
    .mockImplementation(async (url) =>
      String(url) === path
        ? snapshot({ orderVersion: 8, products: [water, loose] })
        : Response.json({ data: { ...outside, name: "Verified name" } }),
    );
  click("Editar Té");
  await screen.findByDisplayValue(tea.name);
  await idle();
  fireEvent.click(screen.getByRole("switch", { name: product.statuses.menu }));
  click(common.save);
  await screen.findByDisplayValue("Verified name");
  expect(button(common.save)).toBeDisabled();
  expect(screen.queryByText(tea.name)).toBeNull();
  expect(screen.getByRole("tab", { selected: true })).toHaveTextContent(
    common.menu,
  );
  expect(
    fetch.mock.calls.filter(([, init]) => init?.method === "PATCH"),
  ).toHaveLength(1);
});
test("a held conflict refresh keeps the same loader and preserves the rejected draft for review", async () => {
  const { fetch } = start();
  await order();
  const write = held(),
    read = held();
  fetch.mockReturnValueOnce(write.promise).mockReturnValueOnce(read.promise);
  click(copy.finish);
  const original = loader();
  write.resolve(fail(409, "VERSION_CONFLICT"));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  expect(loader()).toBe(original);
  read.resolve(snapshot({ orderVersion: 9, products: [] }));
  await idle();
  expect(screen.getByText(common.conflict)).toBeVisible();
  expect(button("Reordenar Water")).toBeDisabled();
  click(common.cancel);
  expect(screen.queryByText("Water")).toBeNull();
});
test("expired replay cannot dispatch another order or authorize a fresh write", async () => {
  const { fetch, workflow } = start();
  await order();
  vi.useFakeTimers();
  fetch.mockResolvedValueOnce(fail(503, "SERVICE_UNAVAILABLE"));
  click(copy.finish);
  await act(() => vi.advanceTimersByTimeAsync(10));
  const retry = workflow()?.operation.retry;
  expect(button("Intentar de nuevo")).toBeEnabled();
  await act(() => vi.advanceTimersByTimeAsync(86340000));
  expect(retry?.()).toBe(false);
  expect(workflow()?.operation.state).toMatchObject({
    phase: "needsReconciliation",
    reason: "expired",
  });
  expect(
    fetch.mock.calls.filter(([, r]) => r?.method === "PATCH"),
  ).toHaveLength(1);
});

test("keeps field context and distinct controls for identical names through moves", async () => {
  start(snapshot({ products: [tea, { ...water, name: tea.name }] }));
  const first = "Té, Hot, Drinks, Producto 1";
  const second = "Té, Hot, Drinks, Producto 2";
  const row = within(await screen.findByRole("group", { name: first }));
  expect(row.getByText(product.sale).parentElement).toHaveTextContent("G$ 0");
  expect(row.getByText(product.stock).parentElement).toHaveTextContent(
    product.untracked,
  );
  expect(
    row.getByRole("switch", { name: product.toggle(first) }),
  ).toBeChecked();
  expect(button(common.edit + " " + second)).toBeEnabled();
  expect(button(group.name)).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText(copy.count(2))).toBeVisible();
  click(copy.start);
  click(copy.down + " " + first);
  expect(button(copy.grip + " " + first)).toHaveFocus();
  expect(button(copy.up + " " + second)).toBeDisabled();
});

function withImage(row: typeof tea, key: string) {
  return {
    ...row,
    imageKey: key,
    imageUrl: origin + "/api/v1/public/media/" + key,
  };
}

function previews() {
  const targets = new Set<Element>();
  let notify: (target: Element, near: boolean) => void;
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(callback: (entries: object[]) => void) {
        notify = (target, near) => callback([{ target, isIntersecting: near }]);
      }
      observe(node: Element) {
        targets.add(node);
      }
      unobserve(node: Element) {
        targets.delete(node);
      }
      disconnect() {
        targets.clear();
      }
    },
  );
  const urls = new Set<string>();
  let index = 0;
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        const url = "blob:preview-" + ++index;
        urls.add(url);
        return url;
      }
      static revokeObjectURL(url: string) {
        urls.delete(url);
      }
    },
  );
  const close = vi.fn();
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(async () => ({ width: 1, height: 1, close })),
  );
  function show(near = true, nodes = [...targets]) {
    act(() => nodes.forEach((node) => notify(node, near)));
  }
  return { show, targets, urls, close };
}

function png() {
  return new Response(
    Uint8Array.from(
      atob(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
      ),
      (c) => c.charCodeAt(0),
    ),
    { headers: { "Content-Type": "image/png" } },
  );
}

test("shares one private read across visible rows and the read-only editor and releases each URL independently", async () => {
  const { show, urls, close, targets } = previews();
  const first = withImage(tea, "shared.png");
  const { fetch, client } = start(
    snapshot({ products: [first, withImage(water, "shared.png"), loose] }),
    "user",
  );
  await screen.findByText(tea.name);
  const read = held();
  fetch
    .mockReturnValueOnce(read.promise)
    .mockResolvedValueOnce(Response.json({ data: first }));
  expect(fetch).toHaveBeenCalledTimes(1);
  show();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(String(fetch.mock.calls[1]?.[0])).toBe(
    origin + "/api/v1/admin/media/shared.png",
  );
  expect(loader()).toBeNull();
  expect(
    screen.getByRole("switch", { name: product.toggle(tea.name) }),
  ).toBeDisabled();
  click("Ver Té");
  await screen.findByDisplayValue("Té");
  await idle();
  expect(fetch).toHaveBeenCalledTimes(3);
  read.resolve(png());
  await waitFor(() => expect(urls.size).toBe(3));
  expect(close).toHaveBeenCalledOnce();
  expect(document.querySelectorAll('.menu-item img[alt=""]')).toHaveLength(2);
  show(false);
  await waitFor(() => expect(urls.size).toBe(1));
  expect(
    urls.has(screen.getByAltText(product.image).getAttribute("src") ?? ""),
  ).toBe(true);
  fetch.mockResolvedValueOnce(Response.json({ success: true }));
  await act(() => signOut(client, api, new AbortController().signal));
  expect(urls.size).toBe(0);
  expect(targets.size).toBe(0);
  expect(
    client.getQueryCache().findAll({ queryKey: ["private"] }),
  ).toHaveLength(0);
});

test("never restores late bytes after authoritative replacement or clearing", async () => {
  const { show, urls } = previews();
  const { client, fetch, key } = start(
    snapshot({ products: [withImage(tea, "old.png"), water] }),
  );
  await screen.findByText(tea.name);
  const old = held();
  fetch.mockReturnValueOnce(old.promise).mockResolvedValueOnce(png());
  show();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(document.querySelector("[data-state=noImage]")).toBeInTheDocument();
  function refresh(row: object) {
    act(() => {
      client.setQueryData(key, { ...data, products: [row, water] });
    });
  }
  refresh(withImage(tea, "new.png"));
  await waitFor(() => expect(urls.size).toBe(1));
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  const current = document.querySelector(".menu-item img");
  await act(async () => old.resolve(png()));
  expect(document.querySelector(".menu-item img")).toBe(current);
  refresh(tea);
  await waitFor(() => expect(urls.size).toBe(0));
  expect(document.querySelectorAll("[data-state=noImage]")).toHaveLength(2);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("bounds thumbnail work, drops queued and offscreen reads and retires the rest on logout", async () => {
  const { show, targets } = previews();
  const products = Array.from({ length: 10 }, (_, i) => ({
    ...withImage(tea, i + ".png"),
    id: crypto.randomUUID(),
    name: "Item " + i,
    sortOrder: 100 + i,
  }));
  const { client, fetch } = start(snapshot({ products }));
  await screen.findByText("Item 0");
  const read = held();
  fetch.mockImplementation(() => read.promise);
  show();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  const nodes = [...targets];
  show(false, nodes.slice(4, 6));
  show(false, nodes.slice(0, 1));
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(6));
  expect(fetch.mock.calls[1]?.[1]?.signal?.aborted).toBe(true);
  expect(String(fetch.mock.calls[5]?.[0])).toMatch(/6\.png$/);
  expect(loader()).toBeNull();
  fetch.mockResolvedValueOnce(Response.json({ success: true }));
  await act(() => signOut(client, api, new AbortController().signal));
  expect(
    fetch.mock.calls.slice(1, 6).every(([, init]) => init?.signal?.aborted),
  ).toBe(true);
  await act(async () => read.resolve(png()));
  expect(fetch).toHaveBeenCalledTimes(7);
  expect(targets.size).toBe(0);
});

test("Strict Mode releases the last preview observer, URL and verified cache entry", async () => {
  const { show, urls, targets } = previews();
  const { client, fetch } = start(
    snapshot({ products: [withImage(tea, "fresh.png")] }),
    "admin",
    true,
  );
  await screen.findByText(tea.name);
  fetch.mockImplementation(async () => png());
  show();
  await waitFor(() => expect(urls.size).toBe(1));
  const key = privateKey(client, catalogKeys.preview("fresh.png"));
  expect(client.getQueryData(key)).toBeInstanceOf(Blob);
  click(group.name);
  await waitFor(() => expect(client.getQueryState(key)).toBeUndefined());
  expect(urls.size).toBe(0);
  expect(targets.size).toBe(0);
});

test("an editor joining a queued key starts immediately without a second download", async () => {
  const { show, urls } = previews();
  const products = Array.from({ length: 6 }, (_, i) => ({
    ...withImage(tea, i + ".png"),
    id: crypto.randomUUID(),
    name: "Item " + i,
    sortOrder: 100 + i,
  }));
  const { fetch } = start(snapshot({ products }));
  await screen.findByText("Item 0");
  const delayed = held();
  fetch.mockImplementation(() => delayed.promise);
  show();
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  fetch
    .mockResolvedValueOnce(Response.json({ data: products[5] }))
    .mockResolvedValueOnce(png());
  click("Editar Item 5");
  await screen.findByDisplayValue("Item 5");
  await waitFor(() => expect(urls.size).toBe(2));
  expect(loader()).toBeNull();
  expect(
    fetch.mock.calls.filter(([url]) => String(url).endsWith("/media/5.png")),
  ).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(7);
});

test("late native decoding closes the bitmap after cancellation without publishing bytes", async () => {
  const { show, urls } = previews();
  const { fetch } = start(snapshot({ products: [withImage(tea, "late.png")] }));
  await screen.findByText(tea.name);
  let finish!: () => void;
  const close = vi.fn();
  const decode = vi.fn(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ width: 1, height: 1, close });
      }),
  );
  vi.stubGlobal("createImageBitmap", decode);
  fetch.mockResolvedValueOnce(png());
  show();
  await waitFor(() => expect(decode).toHaveBeenCalledOnce());
  click(group.name);
  await act(async () => finish());
  expect(close).toHaveBeenCalledOnce();
  expect(urls.size).toBe(0);
});
