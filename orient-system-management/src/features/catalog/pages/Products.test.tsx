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
import { privateKey, sessionKey } from "../../auth";
import { ApiClientContext } from "../../../shared/api/context";
import { createApiClient } from "../../../shared/api/client";
import { CatalogPage } from "./CatalogPage";
import { catalogCopy as common } from "../copy";
import { productCopy as copy } from "../productCopy";
import { catalogKeys } from "../queries/keys";
import * as editors from "../components/ProductEditor";
import * as images from "../images";
import type { ProductDTO } from "../api/products";

const origin = "https://api.example.com";
const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
const key = "8ee7d05f-74ca-4c67-9b14-b758686bbc2d";
const date = "2026-12-01T00:00:00Z";
const product: ProductDTO = {
  id,
  version: 1,
  createdAt: date,
  lastUpdatedAt: date,
  sortOrder: 100,
  name: "Tea",
  description: null,
  subtitle: "Hot",
  categoryId: null,
  categoryName: null,
  menu: { isEnabled: true, isAvailable: true },
  salePrice: 0,
  purchasePrice: 30,
  inventory: {
    isEnabled: true,
    unit: "unit",
    stockQuantity: 0,
    minimumStock: null,
  },
  stockStatus: "out_of_stock",
  imageKey: null,
  imageUrl: null,
};
const imageUrl = origin + "/api/v1/public/media/" + key;
const original = {
  ...product,
  imageKey: "original.png",
  imageUrl: origin + "/api/v1/public/media/original.png",
};
const photo = new Blob(["image"], { type: "image/webp" });
const upload = () =>
  Response.json(
    {
      data: {
        key,
        url: imageUrl,
        sizeBytes: photo.size,
        contentType: photo.type,
      },
    },
    { status: 201 },
  );
const failure = (status: number, code: string) =>
  Response.json(
    { error: { code, message: "Error", requestId: id } },
    { status },
  );
const detail = (data: ProductDTO, status = 200) =>
  Response.json({ data }, { status });
const btn = (name: string) => screen.getByRole("button", { name });
const click = (name: string) => fireEvent.click(btn(name));
const input = () => screen.getByRole("textbox", { name: common.name });
const picker = () => screen.getByLabelText(copy.image);
const fill = (value: string) =>
  fireEvent.change(input(), { target: { value } });
const idle = () =>
  waitFor(() =>
    expect(document.querySelector("[data-ui=loading-modal]")).toBeNull(),
  );
function select() {
  const field = document.querySelector('input[type="file"]');
  if (!field) throw Error();
  fireEvent.change(field, {
    target: { files: [new File(["sample"], "sample.png")] },
  });
}
function deferred<T = Response>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((done) => {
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
function start(role: "user" | "admin" = "admin", original = product) {
  const client = new QueryClient();
  client.setQueryData(sessionKey, {
    status: "verified",
    session: {
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      user: { id, role },
    },
  });
  const state = { row: original, fail: false };
  const reads: string[] = [];
  const writes =
    vi.fn<(path: string, init: RequestInit) => Promise<Response>>();
  const editor = vi.spyOn(editors, "ProductEditor");
  vi.spyOn(images, "optimizeImage").mockResolvedValue(photo);
  vi.spyOn(images, "verifyPreview").mockResolvedValue(photo);
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL() {
        return "blob:test";
      }
      static revokeObjectURL() {}
    },
  );
  vi.stubGlobal("fetch", async (url: URL, init: RequestInit) => {
    const path = url.pathname.slice("/api/v1/admin/".length);
    if (init.method !== "GET") return writes(path + url.search, init);
    if (path === "menu")
      return Response.json({
        data: { orderVersion: 1, categories: [], products: [] },
      });
    reads.push(path + url.search);
    if (path === "products/" + id)
      return state.fail
        ? failure(503, "SERVICE_UNAVAILABLE")
        : detail(state.row);
    if (path.startsWith("media/"))
      return new Response("image", {
        headers: { "Content-Type": "image/webp" },
      });
    const data = path === "products" ? [state.row] : [];
    return Response.json({
      data,
      pagination: {
        offset: 0,
        total: data.length,
        limit: Number(url.searchParams.get("limit")),
      },
    });
  });
  const view = render(
    <QueryClientProvider client={client}>
      <ApiClientContext value={createApiClient({ apiBaseUrl: origin })}>
        <CatalogPage role={role} />
      </ApiClientContext>
    </QueryClientProvider>,
  );
  fireEvent.click(screen.getByRole("tab", { name: common.allProducts }));
  const keys = () =>
    writes.mock.calls.map(([, init]) =>
      new Headers(init.headers).get("Idempotency-Key"),
    );
  const paths = () => writes.mock.calls.map(([path]) => path);
  const payload = (i: number) =>
    JSON.parse(String(writes.mock.calls[i]?.[1].body));
  return { client, state, keys, paths, payload, reads, writes, editor, view };
}
async function create() {
  await screen.findByText("Tea");
  await idle();
  click(copy.create);
  fill("Tea");
  select();
  await screen.findByRole("img");
  await idle();
  click(common.submit);
}
test("user inspects the fresh full product and disabled stock configuration without a submit path", async () => {
  const { writes, editor, reads } = start("user", {
    ...original,
    inventory: {
      isEnabled: false,
      unit: "kg",
      stockQuantity: 1.001,
      minimumStock: 2,
    },
    stockStatus: "not_tracked",
  });
  vi.mocked(images.verifyPreview).mockRejectedValueOnce(Error());
  await screen.findByText("Tea");
  await idle();
  expect(screen.getByRole("switch")).toBeDisabled();
  expect(screen.queryByText(copy.create)).toBeNull();
  expect(reads).toHaveLength(2);
  click("Ver Tea");
  await screen.findByDisplayValue("Tea");
  expect(input()).toHaveAttribute("readonly");
  expect(screen.getByDisplayValue("1.001")).toHaveAttribute("readonly");
  expect(screen.getByDisplayValue("30")).toHaveAttribute("readonly");
  expect(document.querySelector("form")).toBeNull();
  await screen.findByText(copy.previewError);
  expect(picker()).toBeDisabled();
  expect(btn(copy.remove)).toBeDisabled();
  select();
  click(copy.remove);
  expect(images.optimizeImage).not.toHaveBeenCalled();
  expect(
    editor.mock.lastCall?.[0].workflow.admitProduct({
      method: "DELETE",
      id,
      expectedVersion: 1,
    }),
  ).toBe(false);
  expect(writes).not.toHaveBeenCalled();
});
test("pins the original version, requires real changes, keeps the draft after a conflict and blocks both tabs", async () => {
  const { writes, payload, reads } = start("admin", original);
  await screen.findByText("Tea");
  await idle();
  click("Editar Tea");
  await screen.findByDisplayValue("Tea");
  expect(screen.getByText(copy.hidden)).toBeVisible();
  expect(btn(common.save)).toBeDisabled();
  fill(" Tea ");
  expect(btn(common.save)).toBeDisabled();
  fill("Tea break");
  writes.mockResolvedValueOnce(failure(409, "VERSION_CONFLICT"));
  click(common.save);
  await screen.findAllByText(common.conflict);
  await idle();
  expect(input()).toHaveValue("Tea break");
  expect(btn(common.remove)).toBeDisabled();
  expect(picker()).toBeDisabled();
  expect(btn(copy.remove)).toBeDisabled();
  expect(payload(0)).toEqual({ expectedVersion: 1, name: "Tea break" });
  click(common.cancel);
  fireEvent.click(screen.getByRole("tab", { name: common.categories }));
  await screen.findByText(common.empty);
  expect(btn(common.create)).toBeDisabled();
  expect(
    reads.filter((path) => path.startsWith("categories?offset=0&limit=50")),
  ).toHaveLength(1);
});
test("debounces product search for 500ms, clears immediately and never requests invalid Unicode", async () => {
  const { reads } = start();
  await screen.findByText("Tea");
  await idle();
  vi.useFakeTimers();
  const search = screen.getByRole("searchbox");
  const change = (value: string) =>
    fireEvent.change(search, { target: { value } });
  change("  Café  ");
  expect(screen.queryByText("Tea")).toBeNull();
  await act(() => vi.advanceTimersByTimeAsync(499));
  expect(reads).toHaveLength(2);
  await act(() => vi.advanceTimersByTimeAsync(1));
  expect(reads.at(-1)).toContain("q=Caf%C3%A9");
  change("");
  expect(reads.at(-1)).toBe("products?offset=0&limit=25");
  change("a".repeat(101));
  expect(screen.getByText(copy.searchError)).toBeVisible();
  change("x\ud800");
  await act(() => vi.advanceTimersByTimeAsync(510));
  expect(reads).toHaveLength(4);
});
test("availability invalidates products and menu only, without optimistic state or a detail GET", async () => {
  const { client, reads, writes, payload, state } = start("admin", original);
  await screen.findByText("Tea");
  await idle();
  const delay = deferred();
  writes.mockReturnValueOnce(delay.promise);
  const invalidate = vi.spyOn(client, "invalidateQueries");
  fireEvent.click(screen.getByRole("switch"));
  expect(screen.getByRole("switch")).toBeChecked();
  expect(payload(0)).toEqual({
    expectedVersion: 1,
    menu: { isAvailable: false },
  });
  state.row = {
    ...original,
    version: 2,
    menu: { isEnabled: true, isAvailable: false },
  };
  delay.resolve(detail(state.row));
  await screen.findByText(copy.toggled);
  await idle();
  expect(screen.getByRole("switch")).not.toBeChecked();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(invalidate).toHaveBeenCalledTimes(2);
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: privateKey(client, catalogKeys.menu),
    refetchType: "active",
  });
  expect(invalidate).toHaveBeenCalledWith({
    queryKey: privateKey(client, catalogKeys.products),
    refetchType: "active",
  });
  expect(reads).toEqual([
    "products?offset=0&limit=25",
    "categories?offset=0&limit=50",
    "products?offset=0&limit=25",
  ]);
});
test("retries the upload then the product independently and repairs a failed post-save GET without writing", async () => {
  const { writes, paths, keys, state, payload } = start();
  const saved = { ...product, imageKey: key, imageUrl };
  writes
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(upload())
    .mockRejectedValueOnce(Error())
    .mockResolvedValueOnce(detail(saved, 201));
  await create();
  await screen.findByText("Intentar de nuevo");
  expect(paths()).toEqual(["media"]);
  click("Intentar de nuevo");
  await waitFor(() => expect(writes).toHaveBeenCalledTimes(3));
  await screen.findByText("Intentar de nuevo");
  state.fail = true;
  click("Intentar de nuevo");
  await screen.findByText(copy.detailError);
  await screen.findByText(copy.success.POST);
  expect(paths()).toEqual(["media", "media", "products", "products"]);
  expect(keys()[0]).toBe(keys()[1]);
  expect(keys()[2]).toBe(keys()[3]);
  expect(keys()[0]).not.toBe(keys()[2]);
  expect(payload(2)).toEqual({ name: "Tea", imageKey: key });
  expect(payload(3)).toEqual(payload(2));
  state.fail = false;
  state.row = { ...saved, version: 4, name: "Current" };
  click(common.retry);
  await screen.findByDisplayValue("Current");
  expect(btn(common.save)).toBeDisabled();
  expect(writes).toHaveBeenCalledTimes(4);
});
test.each(["reuse", "discard", "unknown"])(
  "retains a staged upload through rejection and permits only safe %s",
  async (mode) => {
    const { writes, paths, keys, payload, state } = start();
    writes
      .mockResolvedValueOnce(upload())
      .mockResolvedValueOnce(failure(422, "VALIDATION_ERROR"));
    await create();
    await screen.findByText(copy.validation);
    if (mode === "discard") {
      writes.mockResolvedValueOnce(new Response(null, { status: 204 }));
      click(common.cancel);
      await idle();
      expect(paths()).toEqual(["media", "products", "media/" + key]);
      expect(writes.mock.calls[2]?.[1].method).toBe("DELETE");
    } else {
      fill("Retry");
      if (mode === "unknown") writes.mockRejectedValueOnce(Error());
      else {
        state.row = { ...product, name: "Retry", imageKey: key, imageUrl };
        writes.mockResolvedValueOnce(detail(state.row, 201));
      }
      click(common.submit);
      if (mode === "unknown") {
        await screen.findByText("Intentar de nuevo");
        fireEvent.click(
          within(
            screen.getByRole("dialog", {
              name: "No pudimos confirmar el resultado.",
            }),
          ).getByText(common.cancel),
        );
        await screen.findAllByText(common.uncertain);
        await idle();
        click(common.cancel);
        fireEvent.click(screen.getByRole("tab", { name: common.categories }));
        await screen.findByText(common.empty);
        expect(btn(common.create)).toBeDisabled();
      } else await screen.findByText(copy.success.POST);
      expect(payload(2)).toEqual({ name: "Retry", imageKey: key });
      expect(paths()).toEqual(["media", "products", "products"]);
    }
    expect(new Set(keys()).size).toBe(3);
  },
);
test.each(["referenced", "timeout", "historical"])(
  "clears the image only after fresh association proof and handles %s",
  async (mode) => {
    const { writes, paths, keys, payload, state } = start("admin", {
      ...product,
      imageKey: key,
      imageUrl,
    });
    await screen.findByText("Tea");
    await idle();
    click("Editar Tea");
    await screen.findByRole("img");
    click(copy.remove);
    state.row = { ...product, version: mode === "historical" ? 3 : 2 };
    writes.mockResolvedValueOnce(detail({ ...product, version: 2 }));
    if (mode === "referenced")
      writes.mockResolvedValueOnce(failure(409, "MEDIA_IN_USE"));
    if (mode === "timeout")
      writes
        .mockRejectedValueOnce(Error())
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
    click(common.save);
    if (mode === "timeout") {
      await screen.findByText("Intentar de nuevo");
      click("Intentar de nuevo");
    }
    await screen.findByText(copy.success.PATCH);
    await idle();
    expect(payload(0)).toEqual({ expectedVersion: 1, imageKey: null });
    if (mode === "historical") expect(paths()).toEqual(["products/" + id]);
    else {
      expect(paths()[1]).toBe("media/" + key);
      expect(keys()[1]).not.toBe(keys()[0]);
      if (mode === "timeout") expect(keys()[2]).toBe(keys()[1]);
      else await screen.findAllByText(copy.inUse);
    }
  },
);
test("a retired editor cannot start the product stage from a late upload", async () => {
  const { view, writes } = start();
  const delayed = deferred();
  writes.mockReturnValueOnce(delayed.promise);
  await create();
  view.unmount();
  expect(writes.mock.calls[0]?.[1].signal?.aborted).toBe(true);
  await act(async () => delayed.resolve(upload()));
  expect(writes).toHaveBeenCalledTimes(1);
});

test("touch and direct submit expose only the appropriate errors and focus the first invalid input", async () => {
  const { writes } = start();
  await screen.findByText("Tea");
  await idle();
  click(copy.create);
  expect(screen.queryByText(common.invalidName)).toBeNull();
  expect(btn(common.submit)).toBeDisabled();
  fireEvent.blur(input());
  expect(screen.getByText(common.invalidName)).toBeVisible();
  const form = input().closest("form");
  if (!form) throw Error();
  fireEvent.submit(form);
  expect(input()).toHaveFocus();
  fill("Tea");
  fireEvent.click(screen.getByRole("switch", { name: copy.statuses.menu }));
  expect(screen.getByText(copy.saleRequired)).toBeVisible();
  fireEvent.submit(form);
  expect(screen.getByRole("textbox", { name: copy.price })).toHaveFocus();
  expect(writes).not.toHaveBeenCalled();
});
test("failed private preview only retries its GET and leaves the persisted key out of an unrelated edit", async () => {
  const { reads, paths, writes, payload, state } = start("admin", {
    ...product,
    imageKey: key,
    imageUrl,
  });
  vi.mocked(images.verifyPreview).mockRejectedValueOnce(Error());
  await screen.findByText("Tea");
  await idle();
  click("Editar Tea");
  await screen.findByText(copy.previewError);
  expect(picker()).toBeEnabled();
  expect(btn(copy.remove)).toBeEnabled();
  expect(btn(common.save)).toBeDisabled();
  const before = reads.length;
  click(common.retry);
  await screen.findByRole("img");
  expect(reads.slice(before)).toEqual(["media/" + key]);
  expect(writes).not.toHaveBeenCalled();
  fill("New");
  state.row = { ...state.row, version: 2, name: "New" };
  writes.mockResolvedValueOnce(detail(state.row));
  click(common.save);
  await screen.findByText(copy.success.PATCH);
  expect(paths()).toEqual(["products/" + id]);
  expect(payload(0)).toEqual({ name: "New", expectedVersion: 1 });
});
test.each(["replace", "clear"])(
  "an unavailable preview allows a deliberate draft %s and retires only the verified displaced image",
  async (mode) => {
    const { writes, paths, payload, state, keys } = start("admin", original);
    vi.mocked(images.verifyPreview).mockRejectedValueOnce(Error());
    await screen.findByText("Tea");
    await idle();
    click("Editar Tea");
    await screen.findByText(copy.previewError);
    const replace = mode === "replace";
    if (replace) {
      select();
      await screen.findByRole("img");
      await idle();
      writes.mockResolvedValueOnce(upload());
    } else {
      click(copy.remove);
      expect(btn(copy.restore)).toBeEnabled();
    }
    expect(screen.queryByText(copy.previewError)).toBeNull();
    expect(writes).not.toHaveBeenCalled();
    const save = deferred();
    writes
      .mockReturnValueOnce(save.promise)
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    click(common.save);
    const requests = [...(replace ? ["media"] : []), "products/" + id];
    await waitFor(() => expect(paths()).toEqual(requests));
    expect(payload(requests.length - 1)).toEqual({
      expectedVersion: 1,
      imageKey: replace ? key : null,
    });
    state.row = {
      ...product,
      version: 2,
      ...(replace && { imageKey: key, imageUrl }),
    };
    save.resolve(detail(state.row));
    await screen.findByText(copy.success.PATCH);
    await idle();
    expect(paths()).toEqual([...requests, "media/" + original.imageKey]);
    expect(writes.mock.lastCall?.[1].method).toBe("DELETE");
    expect(new Set(keys()).size).toBe(requests.length + 1);
    expect(btn(common.save)).toBeDisabled();
  },
);

test("a pending preview never blocks clearing, restoration or cancelling the draft", async () => {
  const { reads, writes } = start("admin", original);
  const pending = deferred<Blob>();
  vi.mocked(images.verifyPreview)
    .mockReturnValueOnce(pending.promise)
    .mockRejectedValueOnce(Error());
  await screen.findByText("Tea");
  await idle();
  click("Editar Tea");
  await screen.findByText(copy.previewLoading);
  await idle();
  expect(picker()).toBeEnabled();
  click(copy.remove);
  expect(btn(common.save)).toBeEnabled();
  click(copy.restore);
  await screen.findByText(copy.previewError);
  await act(async () => pending.resolve(photo));
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.getByText(copy.previewError)).toBeVisible();
  expect(btn(common.save)).toBeDisabled();
  click(copy.remove);
  click(common.cancel);
  click("Editar Tea");
  await screen.findByRole("img");
  expect(btn(common.save)).toBeDisabled();
  expect(reads.filter((path) => path.startsWith("media/"))).toEqual(
    Array(3).fill("media/" + original.imageKey),
  );
  expect(writes).not.toHaveBeenCalled();
});

test("a mismatched PATCH receipt retries only the exact product request and opens fresh detail after historical replay", async () => {
  const { writes, paths, payload, keys, state } = start("admin", original);
  await screen.findByText("Tea");
  await idle();
  click("Editar Tea");
  await screen.findByRole("img");
  select();
  await idle();
  await waitFor(() => expect(btn(common.save)).toBeEnabled());
  writes
    .mockResolvedValueOnce(upload())
    .mockResolvedValueOnce(detail({ ...original, version: 2 }))
    .mockResolvedValueOnce(
      detail({ ...product, version: 2, imageKey: key, imageUrl }),
    );
  click(common.save);
  await screen.findByText("Intentar de nuevo");
  expect(screen.queryByText(copy.success.PATCH)).toBeNull();
  expect(paths()).toEqual(["media", "products/" + id]);
  expect(payload(1)).toEqual({ expectedVersion: 1, imageKey: key });
  expect(picker()).toBeDisabled();
  expect(btn(copy.remove)).toBeDisabled();
  state.row = { ...original, version: 3, name: "Latest" };
  click("Intentar de nuevo");
  await screen.findByDisplayValue("Latest");
  await screen.findByText(copy.success.PATCH);
  await idle();
  expect(paths()).toEqual(["media", "products/" + id, "products/" + id]);
  expect(keys()[1]).not.toBe(keys()[0]);
  expect(keys()[2]).toBe(keys()[1]);
  expect(writes.mock.calls[2]?.[1].body).toBe(writes.mock.calls[1]?.[1].body);
  expect(btn(common.save)).toBeDisabled();
});

test("cancelling recovery after a mismatched POST never abandons the possibly associated upload", async () => {
  const { writes, paths } = start();
  writes
    .mockResolvedValueOnce(upload())
    .mockResolvedValueOnce(detail(product, 201));
  await create();
  const retry = await screen.findByText("Intentar de nuevo");
  const dialog = retry.closest("dialog");
  if (!dialog) throw Error();
  fireEvent.click(within(dialog).getByText(common.cancel));
  await screen.findAllByText(common.uncertain);
  await idle();
  expect(screen.queryByText(copy.success.POST)).toBeNull();
  expect(picker()).toBeDisabled();
  expect(btn(copy.remove)).toBeDisabled();
  click(common.cancel);
  expect(btn(copy.create)).toBeDisabled();
  expect(paths()).toEqual(["media", "products"]);
});
test("confirms the persisted name and version, cancels both prefixes before invalidating, and never deletes historical media", async () => {
  const { reads, paths, writes, client } = start("admin", {
    ...product,
    imageKey: key,
    imageUrl,
    version: 3,
  });
  await screen.findByText("Tea");
  await idle();
  click("Editar Tea");
  await screen.findByRole("img");
  fill("Unsaved");
  const before = reads.length;
  click(common.remove);
  const dialog = screen.getByRole("dialog", { name: copy.confirm });
  expect(within(dialog).getByText(copy.confirmText("Tea"))).toBeVisible();
  expect(reads).toHaveLength(before);
  const cancel = vi.spyOn(client, "cancelQueries");
  const invalidate = vi.spyOn(client, "invalidateQueries");
  writes.mockResolvedValueOnce(new Response(null, { status: 204 }));
  fireEvent.click(within(dialog).getByRole("button", { name: common.remove }));
  await screen.findByText(copy.success.DELETE);
  await idle();
  expect(paths()).toEqual(["products/" + id + "?expectedVersion=3"]);
  expect(writes.mock.calls[0]?.[1]).toMatchObject({
    method: "DELETE",
    body: undefined,
  });
  expect(reads.slice(before)).toEqual(["products?offset=0&limit=25"]);
  expect(cancel.mock.invocationCallOrder.at(-1)).toBeLessThan(
    invalidate.mock.invocationCallOrder[0] ?? 0,
  );
  expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
    privateKey(client, catalogKeys.products),
    privateKey(client, catalogKeys.categories),
    privateKey(client, catalogKeys.menu),
  ]);
  expect(screen.getByRole("searchbox")).toHaveFocus();
});
test("abandoning an uncertain upload does not save, delete, or refresh unrelated resources", async () => {
  const { reads, paths, writes } = start();
  writes.mockRejectedValueOnce(Error());
  await create();
  const retry = await screen.findByText("Intentar de nuevo");
  const dialog = retry.closest("dialog");
  if (!dialog) throw Error();
  expect(dialog).toHaveTextContent(copy.uploadRecovery);
  fireEvent.click(within(dialog).getByText(common.cancel));
  await screen.findAllByText(common.uncertain);
  await idle();
  click(common.cancel);
  expect(btn(copy.create)).toBeDisabled();
  expect(paths()).toEqual(["media"]);
  expect(reads).toHaveLength(2);
});
test("rechecks the pinned category after upload and reuses the same asset once the choice is corrected", async () => {
  const { client, writes, paths, state, payload } = start("admin", {
    ...product,
    categoryId: id,
    categoryName: "Tea group",
  });
  await screen.findByText("Tea");
  await idle();
  const optionsKey = privateKey(client, catalogKeys.options);
  const choices = [{ value: id, label: "Tea group" }];
  act(() => {
    client.setQueryData(optionsKey, choices);
  });
  click("Editar Tea");
  await screen.findByDisplayValue("Tea");
  await idle();
  select();
  await screen.findByRole("img");
  await idle();
  const delay = deferred();
  writes.mockReturnValueOnce(delay.promise);
  click(common.save);
  await waitFor(() => expect(paths()).toEqual(["media"]));
  await act(async () => {
    client.setQueryData(optionsKey, []);
    delay.resolve(upload());
  });
  await screen.findByText(copy.missingCategory);
  await idle();
  expect(btn(common.save)).toBeDisabled();
  expect(paths()).toEqual(["media"]);
  act(() => {
    client.setQueryData(optionsKey, choices);
  });
  await waitFor(() => expect(btn(common.save)).toBeEnabled());
  state.row = { ...state.row, version: 2, imageKey: key, imageUrl };
  writes.mockResolvedValueOnce(detail(state.row));
  click(common.save);
  await screen.findByText(copy.success.PATCH);
  expect(payload(1)).toEqual({ expectedVersion: 1, imageKey: key });
  expect(paths()).toEqual(["media", "products/" + id]);
});
test("refuses a rechecked version after upload and cannot delete or save from that stale form", async () => {
  const { client, writes, paths } = start();
  await screen.findByText("Tea");
  await idle();
  click("Editar Tea");
  await screen.findByDisplayValue("Tea");
  await idle();
  select();
  await screen.findByRole("img");
  await idle();
  const delay = deferred();
  writes.mockReturnValueOnce(delay.promise);
  click(common.save);
  await waitFor(() => expect(paths()).toEqual(["media"]));
  await act(async () => {
    client.setQueryData(privateKey(client, catalogKeys.productDetail(id)), {
      ...product,
      version: 2,
    });
    delay.resolve(upload());
  });
  await screen.findAllByText(common.conflict);
  await idle();
  expect(btn(common.save)).toBeDisabled();
  click(common.cancel);
  expect(paths()).toEqual(["media"]);
});

test.each(["create", "enable", "ambiguous"])(
  "capacity during %s preserves the staged key and respects earlier ambiguity",
  async (mode) => {
    const { writes, paths, payload, keys, state } = start("admin", {
      ...product,
      menu: null,
    });
    await screen.findByText("Tea");
    await idle();
    const edit = mode === "enable";
    click(edit ? "Editar Tea" : copy.create);
    if (edit) await screen.findByDisplayValue("Tea");
    else fill("New tea");
    await idle();
    fireEvent.click(screen.getByRole("switch", { name: copy.statuses.menu }));
    if (!edit)
      fireEvent.change(screen.getByRole("textbox", { name: copy.price }), {
        target: { value: "1200" },
      });
    select();
    await screen.findByRole("img");
    await idle();
    const field = input();
    writes.mockResolvedValueOnce(upload());
    if (mode === "ambiguous") writes.mockRejectedValueOnce(Error());
    writes.mockResolvedValueOnce(failure(422, "MENU_CAPACITY_EXCEEDED"));
    click(edit ? common.save : common.submit);
    if (mode === "ambiguous") {
      fireEvent.click(await screen.findByText("Intentar de nuevo"));
      await screen.findAllByText(common.uncertain);
      expect(screen.queryByText("Capacidad máxima del menú")).toBeNull();
      expect(keys()[1]).toBe(keys()[2]);
      expect(paths()).toEqual(["media", "products", "products"]);
      return;
    }
    const alert = within(
      await screen.findByRole("dialog", { name: "Capacidad máxima del menú" }),
    );
    expect(alert.getByText(/fuera del menú/)).toBeVisible();
    expect(alert.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText(copy.validation)).toBeNull();
    click("OK");
    expect(input()).toBe(field);
    expect(input()).toHaveValue(edit ? "Tea" : "New tea");
    fireEvent.click(screen.getByRole("switch", { name: copy.statuses.menu }));
    state.row = { ...state.row, imageKey: key, imageUrl };
    writes.mockResolvedValueOnce(detail(state.row, edit ? 200 : 201));
    click(edit ? common.save : common.submit);
    await screen.findByText(edit ? copy.success.PATCH : copy.success.POST);
    const path = edit ? "products/" + id : "products";
    expect(paths()).toEqual(["media", path, path]);
    expect(new Set(keys()).size).toBe(3);
    expect(payload(1)).toMatchObject({
      imageKey: key,
      menu: { isEnabled: true },
    });
    expect(payload(2).imageKey).toBe(key);
    expect(payload(2).menu).toBeUndefined();
    if (edit) expect(payload(2).expectedVersion).toBe(1);
  },
);
