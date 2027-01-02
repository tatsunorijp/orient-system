import { expect, test, type Page, type Route } from "@playwright/test";
import { apiBaseUrl, reply, sessionDocument, sessionUrl } from "./api";
import { managerCsp } from "./manager-csp";

const url = apiBaseUrl + "/api/v1/admin/categories";
const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
const timestamp = "2026-12-01T00:00:00Z";
const tea = {
  id,
  name: "Tea",
  description: "Hot drinks",
  version: 1,
  productCount: 3,
  sortOrder: 100,
  createdAt: timestamp,
  lastUpdatedAt: timestamp,
};
const error = (code: string) => ({
  error: { code, requestId: id, message: "Private details" },
});
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

async function start(page: Page, role = "admin") {
  const session = sessionDocument();
  session.data.user.role = role;
  const writes: Route[] = [];
  const reads: URL[] = [];
  const calls: string[] = [];
  const data = { rows: [tea], detail: tea, fail: false };
  await page.route("**/products", async (route) => {
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: {
        ...response.headers(),
        "Content-Security-Policy": managerCsp(),
      },
    });
  });
  await page.route("**/config.json", (route) =>
    route.fulfill({ json: { apiBaseUrl } }),
  );
  await page.route(sessionUrl, (route) => reply(route, 200, session));
  await page.route(url + "**", async (route) => {
    if (
      route.request().url().endsWith("offset=0&limit=50") &&
      (await page
        .getByRole("tabpanel", { name: "Todos los productos" })
        .isVisible())
    )
      return reply(route, 200, {
        data: [tea],
        pagination: { total: 1, offset: 0, limit: 50 },
      });
    const request = route.request();
    const endpoint = new URL(request.url());
    calls.push(request.method());
    if (request.method() !== "GET") {
      writes.push(route);
      return;
    }
    expect(await request.headerValue("Idempotency-Key")).toBeNull();
    reads.push(endpoint);
    if (data.fail) return reply(route, 503, error("SERVICE_UNAVAILABLE"));
    if (endpoint.pathname.endsWith("/" + data.detail.id))
      return reply(route, 200, { data: data.detail });
    const limit = Number(endpoint.searchParams.get("limit"));
    const offset = Number(endpoint.searchParams.get("offset"));
    return reply(route, 200, {
      data: data.rows,
      pagination: { offset, limit, total: data.rows.length },
    });
  });
  async function write(index: number) {
    await expect.poll(() => writes.length).toBe(index + 1);
    const route = writes[index];
    if (!route) throw Error("Missing write");
    expect(await route.request().headerValue("Idempotency-Key")).toMatch(
      /^[a-f\d-]{36}$/,
    );
    return route;
  }
  await page.route(apiBaseUrl + "/api/v1/admin/products?**", (route) =>
    reply(route, 200, {
      data: [],
      pagination: { offset: 0, limit: 25, total: 0 },
    }),
  );
  await page.route(apiBaseUrl + "/api/v1/admin/menu", (route) =>
    reply(route, 200, {
      data: { orderVersion: 1, categories: [], products: [] },
    }),
  );
  await page.goto("/products");
  await page.getByRole("tab", { name: "Categorías" }).click();
  await page.getByRole("table").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { data, reads, calls, writes, write };
}

for (const theme of ["light", "dark"] as const) {
  test(
    "category controls, native forms, confirmation and 320px reflow in " +
      theme,
    async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 1440, height: 900 });
      const { data, write, writes } = await start(page, "owner");
      const search = page.getByRole("searchbox", { name: "Buscar categorías" });
      const create = button(page, "Nueva categoría");
      const edit = button(page, "Editar Tea");
      const name = page.getByRole("textbox", { name: "Nombre" });
      const description = page.getByRole("textbox", { name: "Descripción" });
      const snapshot = (name: string) =>
        page.screenshot({ path: info.outputPath(theme + "-" + name + ".png") });
      await expect(search).toHaveCSS("width", "320px");
      await expect(create).toHaveCSS("width", "194px");
      await expect(page.getByRole("row").last()).toHaveCSS("height", "72px");
      await expect(page.getByRole("columnheader").first()).toHaveCSS(
        "font-size",
        "12px",
      );
      await expect(page.getByRole("columnheader").first()).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(241, 243, 241)" : "rgb(38, 50, 48)",
      );
      await expect(page.locator(".lucide-shapes")).toHaveAttribute(
        "width",
        "20",
      );
      await page.getByRole("tabpanel").focus();
      await page.keyboard.press("Tab");
      await expect(search).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(create).toBeFocused();
      await expect(create).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("Enter");
      const editor = page.getByRole("dialog");
      await expect(editor).toHaveCSS("width", "600px");
      await expect(button(page, "Cerrar")).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(name).toBeFocused();
      await expect(button(page, "Crear")).toBeDisabled();
      await expect(name).not.toHaveAttribute("aria-invalid", "true");
      await name.press("Enter");
      await expect(name).toHaveAttribute("aria-invalid", "true");
      await page.keyboard.press("Escape");
      await expect(create).toBeFocused();
      await create.click();
      await button(page, "Cerrar").click();
      await create.click();
      await name.fill(" Coffee ");
      await description.fill(" Morning\nservice ");
      await snapshot("create");
      await name.press("Enter");
      const post = await write(0);
      expect(post.request().postDataJSON()).toEqual({
        name: "Coffee",
        description: "Morning\nservice",
      });
      expect(post.request().method()).toBe("POST");
      await expect(
        page.getByRole("heading", { name: "Procesando solicitud" }),
      ).toBeFocused();
      const coffee = {
        ...tea,
        id: "715aa502-3805-4b2b-9acd-53ec251462d2",
        name: "Coffee",
        description: "Morning\nservice",
      };
      data.rows = [coffee, tea];
      data.detail = coffee;
      const shell = await page.locator("dialog[data-ui=modal]").elementHandle();
      await reply(post, 201, { data: coffee });
      await expect(editor).toHaveCount(1);
      await expect(editor).toHaveAccessibleName("Editar categoría");
      await expect(name).toHaveValue("Coffee");
      await expect(button(page, "Guardar cambios")).toBeDisabled();
      await expect(editor.getByRole("status")).toHaveText("Categoría creada.");
      await expect(page.locator('[data-ui="toast"]')).toHaveCount(1);
      expect(
        await shell?.evaluate(
          (node) =>
            node.matches(":modal") && node.contains(document.activeElement),
        ),
      ).toBe(true);
      await expect(page.getByText("Coffee")).toBeVisible();
      await snapshot("toast");
      await button(page, "Cerrar notificación").click();
      await expect(page.locator('[data-ui="toast"]')).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect(create).toBeFocused();
      data.detail = tea;
      await edit.click();
      await expect(name).toHaveValue("Tea");
      await snapshot("edit");
      await name.fill("Unsaved");
      await button(page, "Eliminar").click();
      const confirmation = page.getByRole("dialog", {
        name: "¿Eliminar categoría?",
      });
      await expect(confirmation).toContainText("“Tea”");
      await expect(confirmation).toContainText("quedarán sin categoría");
      await snapshot("delete");
      await page.keyboard.press("Escape");
      await expect(button(page, "Eliminar")).toBeFocused();
      await expect(name).toHaveValue("Unsaved");
      await button(page, "Cancelar").click();
      await expect(edit).toBeFocused();
      await edit.click();
      await description.fill(" ");
      await button(page, "Guardar cambios").click();
      const patch = await write(1);
      expect(patch.request().method()).toBe("PATCH");
      expect(patch.request().postDataJSON()).toEqual({
        expectedVersion: 1,
        name: "Tea",
        description: null,
      });
      data.detail = { ...tea, version: 2 };
      data.rows = [coffee, data.detail];
      await reply(patch, 200, { data: { ...data.detail, description: null } });
      await expect(editor.getByText("Categoría actualizada.")).toBeVisible();
      await expect(description).toHaveValue(tea.description);
      await expect(button(page, "Guardar cambios")).toBeDisabled();
      await button(page, "Eliminar").click();
      await confirmation.getByRole("button", { name: "Eliminar" }).click();
      const removal = await write(2);
      expect(removal.request().method()).toBe("DELETE");
      expect(removal.request().url()).toBe(
        url + "/" + id + "?expectedVersion=2",
      );
      expect(removal.request().postData()).toBeNull();
      data.rows = [
        coffee,
        ...["Desserts", "Drinks", "Lunch", "Sides"].map((name, index) => ({
          ...tea,
          id: id.slice(0, -1) + (index + 3),
          name,
          description: "Seasonal selection",
        })),
      ];
      await removal.fulfill({
        status: 204,
        headers: {
          "Access-Control-Allow-Origin": new URL(page.url()).origin,
          "Access-Control-Allow-Credentials": "true",
        },
      });
      await expect(page.getByText("Categoría eliminada.")).toBeVisible();
      await expect(search).toBeFocused();
      await expect(edit).toHaveCount(0);
      await button(page, "Cerrar notificación").click();
      await snapshot("list");
      await page.setViewportSize({ width: 320, height: 640 });
      data.rows = [
        { ...tea, name: "X".repeat(100), description: "D".repeat(1000) },
      ];
      await search.fill("X");
      await expect(page.getByText(data.rows[0]?.name ?? "")).toBeVisible();
      const region = page.getByRole("region", { name: "Categorías" });
      expect(
        await region.evaluate((el) => el.scrollWidth > el.clientWidth),
      ).toBe(true);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      await snapshot("mobile");
      await create.click();
      await expect(editor).toBeInViewport({ ratio: 1 });
      expect(
        await editor.evaluate((el) => el.scrollWidth <= el.clientWidth),
      ).toBe(true);
      await snapshot("mobile-editor");
      await page.keyboard.press("Escape");
      await expect(create).toBeFocused();
      expect(writes).toHaveLength(3);
    },
  );
}

test("read-only users search and select server page sizes without write controls", async ({
  page,
}) => {
  const { reads, writes } = await start(page, "user");
  await expect(page.getByRole("columnheader")).toHaveText([
    "Categoría",
    "Descripción",
    "Productos",
    "Ver",
  ]);
  const eye = button(page, "Ver Tea");
  await expect(eye.locator(".lucide-eye")).toBeVisible();
  await eye.click();
  const view = page.getByRole("dialog", { name: "Ver categoría" });
  await expect(view.getByLabel("Nombre")).toHaveValue(tea.name);
  await expect(view.getByLabel("Descripción")).toHaveValue(tea.description);
  await expect(view.locator(":is(input,textarea)[readonly]")).toHaveCount(2);
  await expect(view).toContainText("Productos · 3");
  await expect(view.getByRole("button")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(eye).toBeFocused();
  expect(reads.pop()?.pathname).toBe(new URL(url).pathname + "/" + id);
  await expect(page.locator("form")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Nueva categoría|Editar |Eliminar/ }),
  ).toHaveCount(0);
  await page.getByRole("searchbox").fill("  Té %_  ");
  await expect.poll(() => reads.length).toBe(2);
  await expect(page.getByText("Tea")).toBeVisible();
  for (const size of [10, 50, 25]) {
    await page.getByRole("combobox").click();
    await page.getByRole("option", { name: String(size), exact: true }).click();
    await expect
      .poll(() => reads.at(-1)?.search)
      .toBe("?q=T%C3%A9+%25_&offset=0&limit=" + size);
    await expect(page.getByRole("combobox")).toBeFocused();
  }
  expect(reads).toHaveLength(5);
  expect(writes).toHaveLength(0);
});

test("sticks on conflict until a deliberate reload and retries failed reads without writing", async ({
  page,
}) => {
  const { write, data, writes } = await start(page);
  await button(page, "Editar Tea").click();
  const name = page.getByLabel("Nombre", { exact: true });
  await name.fill("Draft");
  await name.press("Enter");
  const first = await write(0);
  data.detail = { ...tea, name: "Changed", version: 2 };
  data.rows = [data.detail];
  await reply(first, 409, error("VERSION_CONFLICT"));
  const warning = "Los datos están desactualizados, recarga la pagina";
  await expect(page.getByText(warning)).toHaveCount(2);
  await expect(page.getByRole("dialog").getByText(warning)).toBeVisible();
  await expect(name).toHaveValue("Draft");
  await expect(button(page, "Guardar cambios")).toBeDisabled();
  await expect(button(page, "Eliminar")).toBeDisabled();
  await expect(button(page, "Revisar datos")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByText(warning)).toBeVisible();
  await expect(button(page, "Nueva categoría")).toBeDisabled();
  await button(page, "Ver Changed").click();
  await expect(name).toHaveValue("Changed");
  await expect(name).toHaveAttribute("readonly", "");
  await page.reload();
  await page.getByRole("tab", { name: "Categorías" }).click();
  await button(page, "Editar Changed").click();
  await name.fill("Draft");
  await name.press("Enter");
  const second = await write(1);
  expect(second.request().postDataJSON()).toMatchObject({
    name: "Draft",
    expectedVersion: 2,
  });
  data.fail = true;
  await reply(second, 200, { data: { ...tea, name: "Draft", version: 3 } });
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Categoría actualizada.")).toBeVisible();
  await expect(
    dialog.getByText("No se pudo verificar la categoría."),
  ).toBeVisible();
  await expect(name).toHaveCount(0);
  data.fail = false;
  data.detail = { ...tea, name: "Latest", version: 4 };
  data.rows = [data.detail];
  await dialog.getByRole("button", { name: "Reintentar" }).click();
  await expect(name).toHaveValue("Latest");
  await page.keyboard.press("Escape");
  await button(page, "Reintentar").click();
  await expect(page.getByText("Latest")).toBeVisible();
  expect(writes).toHaveLength(2);
});

test("successive edits use fresh versions and one expiring floating toast", async ({
  page,
}) => {
  await page.clock.install();
  const { write, data, writes } = await start(page);
  await button(page, "Editar Tea").click();
  const editor = page.getByRole("dialog", { name: "Editar categoría" });
  const name = editor.getByLabel("Nombre", { exact: true });
  const save = button(page, "Guardar cambios");
  for (const i of [0, 1]) {
    await name.fill("Tea " + i);
    await save.click();
    const patch = await write(i);
    expect(patch.request().postDataJSON().expectedVersion).toBe(
      data.detail.version,
    );
    data.detail = { ...tea, name: "Saved " + i, version: 3 + i };
    await reply(patch, 200, { data: tea });
    await expect(name).toHaveValue(data.detail.name);
    await expect(editor.getByRole("status")).toHaveText(
      "Categoría actualizada.",
    );
    await expect(save).toBeDisabled();
    await expect(button(page, "Cerrar")).toBeFocused();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
  }
  await page.clock.fastForward(4501);
  await expect(page.locator('[data-ui="toast"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(button(page, "Editar Tea")).toBeFocused();
  expect(writes).toHaveLength(2);
});

test("a timed-out create cannot be replaced after cancellation, closing and empty and matching reads", async ({
  page,
}) => {
  await page.clock.install();
  const { data, writes, write } = await start(page);
  await button(page, "Nueva categoría").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Coffee");
  await button(page, "Crear").click();
  await write(0);
  await page.clock.fastForward(15001);
  const alert = page.getByRole("dialog", { name: /No recibimos/ });
  await alert.getByRole("button", { name: "Cancelar" }).click();
  await expect(button(page, "Crear")).toBeDisabled();
  await expect(button(page, "Cerrar")).toBeFocused();
  await page.locator("form").evaluate((form) => {
    if (form instanceof HTMLFormElement) form.requestSubmit();
  });
  await page.keyboard.press("Escape");
  await expect(button(page, "Nueva categoría")).toBeDisabled();
  const search = page.getByRole("searchbox");
  data.rows = [];
  await search.fill("Missing");
  await expect(page.getByText("No se encontraron categorías.")).toBeVisible();
  data.rows = [{ ...tea, name: "Coffee" }];
  await search.fill("Coffee");
  await expect(button(page, "Ver Coffee")).toBeVisible();
  await expect(button(page, "Nueva categoría")).toBeDisabled();
  await expect(
    page.getByText(/La operación pudo haberse realizado/),
  ).toBeVisible();
  await expect(page.getByText("Categoría creada.")).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

test("FORBIDDEN blocks direct resubmission during Auth revalidation and drops the draft on role change", async ({
  page,
}) => {
  const { write, writes } = await start(page);
  const recheck = page.waitForRequest(sessionUrl);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(sessionUrl, async (route) => {
    await held;
    const session = sessionDocument();
    session.data.user.role = "user";
    await reply(route, 200, session);
  });
  await button(page, "Nueva categoría").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Draft");
  await button(page, "Crear").click();
  await reply(await write(0), 403, error("FORBIDDEN"));
  await recheck;
  await expect(button(page, "Crear")).toBeDisabled();
  await page.locator("form").evaluate((form) => {
    if (form instanceof HTMLFormElement) form.requestSubmit();
  });
  release();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("tab", { name: "Categorías" }).click();
  await expect(page.getByRole("table")).toBeVisible();
  await expect(button(page, "Nueva categoría")).toHaveCount(0);
  await expect(button(page, "Editar Tea")).toHaveCount(0);
  expect(writes).toHaveLength(1);
  await expect(page).toHaveURL("/products");
});

test("a confirmed expired session drops all category dialogs and returns through the protected route", async ({
  page,
}) => {
  const { write, writes } = await start(page);
  await button(page, "Nueva categoría").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Draft");
  await button(page, "Crear").click();
  await reply(await write(0), 401, error("SESSION_EXPIRED"));
  await expect(page).toHaveURL("/login");
  await expect(
    page.getByText("Tu sesión venció. Volvé a iniciar sesión."),
  ).toBeVisible();
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
  expect(writes).toHaveLength(1);
});

for (const theme of ["light", "dark"] as const) {
  test(
    "page scrolling and page-size geometry in " + theme,
    async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme });
      const { data, reads } = await start(page);
      const sizes = page.getByRole("combobox");
      const region = page.getByRole("region", { name: "Categorías" });
      const options = page.getByRole("listbox");
      const selected = page.getByRole("option", { selected: true });
      for (const width of [1440, 390, 320]) {
        await page.setViewportSize({ width, height: 680 });
        for (const [size, key] of [
          [10, "Home"],
          [25, "ArrowDown"],
          [50, "End"],
        ] as const) {
          data.rows = Array.from({ length: size }, (_, index) => ({
            ...tea,
            id: id.slice(0, -3) + String(index).padStart(3, "0"),
            name: "Tea " + index,
            description: index === 0 ? "X".repeat(1000) : "Hot drinks",
          }));
          await sizes.press("Enter");
          await page.keyboard.press(key);
          await page.keyboard.press("Enter");
          await expect(page.getByRole("row")).toHaveCount(size + 1);
          await expect(sizes).toBeFocused();
          expect(reads.at(-1)?.searchParams.get("limit")).toBe(String(size));
          const box = await region.evaluate((el) => ({
            vertical: el.scrollHeight > el.clientHeight,
            horizontal: el.scrollWidth > el.clientWidth,
            page: document.documentElement.scrollWidth,
          }));
          expect(box).toEqual({
            vertical: width === 1440,
            horizontal: width !== 1440,
            page: width,
          });
          await expect(region.locator("th").first()).toHaveCSS(
            "position",
            "sticky",
          );
          if (width !== 1440) {
            const action = button(page, "Editar Tea " + (size - 1));
            await action.focus();
            await expect(action).toBeInViewport();
            expect(
              await region.evaluate(
                (el) =>
                  el.scrollLeft > 0 && el.scrollTop === 0 && window.scrollY > 0,
              ),
            ).toBe(true);
          }
          await sizes.evaluate((el) => el.scrollIntoView({ block: "end" }));
          await sizes.press("Enter");
          await expect(options).toBeInViewport({ ratio: 1 });
          await expect(selected).toHaveText(String(size));
          expect(
            await selected.evaluate((el) => {
              const text = el.querySelector("span"),
                check = el.querySelector("svg");
              if (!text || !check) return false;
              const a = text.getBoundingClientRect(),
                b = check.getBoundingClientRect();
              return (
                a.height === parseFloat(getComputedStyle(text).lineHeight) &&
                b.width === 18 &&
                a.right <= b.left &&
                el.scrollWidth <= el.clientWidth
              );
            }),
          ).toBe(true);
          expect(
            await options.evaluate(
              (el) =>
                el.getBoundingClientRect().bottom <=
                (document
                  .querySelector('[role="combobox"]')
                  ?.getBoundingClientRect().top ?? 0),
            ),
          ).toBe(true);
          if (size === 50)
            await page.screenshot({
              path: info.outputPath(theme + "-" + width + "-sizes.png"),
            });
          await page.keyboard.press("Escape");
          await expect(sizes).toBeFocused();
        }
      }
    },
  );
}

async function holdReads(page: Page) {
  const reads: Route[] = [];
  await page.route(url + "**", async (route) => {
    if (
      route.request().url().endsWith("offset=0&limit=50") &&
      (await page
        .getByRole("tabpanel", { name: "Todos los productos" })
        .isVisible())
    )
      return route.fallback();
    if (route.request().method() === "GET") reads.push(route);
    else await route.fallback();
  });
  async function take(detail: boolean) {
    const matches = (route: Route) =>
      route
        .request()
        .url()
        .endsWith("/" + id) === detail;
    await expect.poll(() => reads.some(matches)).toBe(true);
    const [route] = reads.splice(reads.findIndex(matches), 1);
    if (!route) throw Error("Expected a category GET");
    return route;
  }
  return {
    list: async (total = 1) => {
      const route = await take(false);
      const { searchParams } = new URL(route.request().url());
      const offset = Number(searchParams.get("offset"));
      const limit = Number(searchParams.get("limit"));
      await reply(route, 200, {
        data: [tea],
        pagination: { offset, limit, total },
      });
      return searchParams;
    },
    detail: async () =>
      reply(await take(true), 200, { data: { ...tea, version: 4 } }),
  };
}

for (const theme of ["light", "dark"] as const) {
  for (const width of [1440, 390, 320]) {
    test(`floating toast and uninterrupted native blocking at ${width}px in ${theme}`, async ({
      page,
    }, info) => {
      await page.clock.install();
      await page.emulateMedia({
        colorScheme: theme,
        reducedMotion: "reduce",
      });
      const height = width === 320 ? 640 : 900;
      const margin = width < 640 ? 16 : 24;
      await page.setViewportSize({ width, height });
      const { write, writes, reads } = await start(page);
      const editor = page.locator("dialog:has(.category-editor)");
      const loading = page.locator('dialog[data-ui="loading-modal"]:modal');
      const toast = page.locator('[data-ui="toast"]');
      const popovers = page.locator("[popover]:popover-open");
      const close = button(page, "Cerrar");
      const dismiss = button(page, "Cerrar notificación");
      const layout = () =>
        editor.evaluate((el) =>
          [
            el,
            ...el.querySelectorAll("form, input, textarea, .category-actions"),
          ].map((node) => node.getBoundingClientRect().toJSON()),
        );
      const snapshot = (step: string) =>
        page.screenshot({
          path: info.outputPath(`${theme}-${width}-${step}.png`),
        });
      const hit = () =>
        toast.locator("button").evaluate((el) => {
          const rect = el.getBoundingClientRect();
          return el.contains(
            document.elementFromPoint(
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            ),
          );
        });
      await button(page, "Editar Tea").click();
      await expect(close).toBeFocused();
      const before = await layout();
      await page.getByLabel("Nombre", { exact: true }).fill("Draft");
      await button(page, "Guardar cambios").click();
      const patch = await write(0);
      await expect(loading).toHaveCount(1);
      const continuous = await loading.evaluateHandle((el) => {
        let changes = 0;
        new MutationObserver(() => changes++).observe(el, {
          attributes: true,
          attributeFilter: ["open"],
        });
        return () =>
          changes === 0 &&
          el.matches(":modal") &&
          el.contains(document.activeElement);
      });
      const held = await holdReads(page);
      await reply(patch, 200, { data: tea });
      await held.detail();
      await expect(editor.locator("input")).toHaveValue(tea.name);
      await page.clock.fastForward(6000);
      await expect(toast).toHaveCount(0);
      await expect(loading.getByRole("status")).toHaveCount(1);
      await expect(loading.locator("svg")).toHaveCSS("animation-name", "none");
      expect(await continuous.evaluate((check) => check())).toBe(true);
      await snapshot("saving");
      await held.list();
      await expect(loading).toHaveCount(0);
      await expect(popovers).toHaveCount(1);
      await expect(
        editor.locator('[popover="manual"]:popover-open [role="status"]'),
      ).toHaveText("Categoría actualizada.");
      await expect(page.getByRole("status")).toHaveCount(1);
      await expect(close).toBeFocused();
      expect(await layout()).toEqual(before);
      const box = await toast.boundingBox();
      expect(box).toEqual({
        x: width - margin - Math.min(360, width - 2 * margin),
        y: height - margin - 56,
        width: Math.min(360, width - 2 * margin),
        height: 56,
      });
      expect(await hit()).toBe(true);
      await snapshot("floating");
      if (width === 320) {
        await page.setViewportSize({ width, height: 360 });
        await editor.evaluate((el) => (el.scrollTop = el.scrollHeight));
        expect(await editor.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
        expect(await toast.boundingBox()).toEqual({
          ...box,
          y: 360 - margin - 56,
        });
        expect(await hit()).toBe(true);
        await page.setViewportSize({ width, height });
      }
      await button(page, "Eliminar").click();
      const confirm = page.getByRole("dialog", {
        name: "¿Eliminar categoría?",
      });
      await expect(confirm).toBeVisible();
      expect(reads).toHaveLength(2);
      expect(await hit()).toBe(false);
      await confirm.getByRole("button", { name: "Eliminar" }).focus();
      // The real Query focus listener refreshes both visible resources.
      await page.evaluate(() =>
        window.dispatchEvent(new Event("visibilitychange")),
      );
      await expect(loading).toHaveCount(1);
      await expect(page.locator("dialog:modal")).toHaveCount(3);
      await expect(loading.getByRole("heading")).toBeFocused();
      await snapshot("stack");
      await page.keyboard.press("Escape");
      await page.mouse.click(4, 4);
      await page.clock.fastForward(5000);
      await held.list();
      await expect(loading).toHaveCount(1);
      await expect(popovers).toHaveCount(1);
      expect(await hit()).toBe(false);
      await held.detail();
      await expect(loading).toHaveCount(0);
      await expect(
        confirm.getByRole("button", { name: "Eliminar" }),
      ).toBeEnabled();
      expect(
        await confirm.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
      await page.keyboard.press("Escape");
      await expect(confirm).toHaveCount(0);
      await expect(button(page, "Eliminar")).toBeFocused();
      expect(await hit()).toBe(true);
      await page.keyboard.press("Tab");
      await page.keyboard.press("Tab");
      await expect(dismiss).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(toast).toHaveCount(0);
      await expect(popovers).toHaveCount(0);
      await expect(button(page, "Cancelar")).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(page.locator("dialog:modal")).toHaveCount(0);
      expect(writes).toHaveLength(1);
    });
  }
}

test("the list blocks on dispatch and returns focus to search and page size", async ({
  page,
}) => {
  await start(page);
  const held = await holdReads(page);
  const loading = page.locator('dialog[data-ui="loading-modal"]:modal');
  const search = page.getByRole("searchbox");
  const size = page.getByRole("combobox");
  await page.reload();
  await page.getByRole("tab", { name: "Categorías" }).click();
  await expect(loading.getByRole("heading")).toBeFocused();
  await expect(page.getByRole("status")).toHaveCount(1);
  await held.list(26);
  await expect(loading).toHaveCount(0);
  await search.fill("Green Tea");
  await expect(search).toBeFocused();
  await expect(loading.getByRole("heading")).toBeFocused();
  expect((await held.list(26)).get("q")).toBe("Green Tea");
  await expect(search).toBeFocused();
  await size.click();
  await page.getByRole("option", { name: "10", exact: true }).click();
  await expect(loading.getByRole("heading")).toBeFocused();
  await expect(page.locator(":popover-open")).toHaveCount(0);
  expect((await held.list(26)).get("limit")).toBe("10");
  await expect(size).toBeFocused();
  await button(page, "Página siguiente").click();
  await expect(loading.getByRole("heading")).toBeFocused();
  expect((await held.list(26)).get("offset")).toBe("10");
  await expect(loading).toHaveCount(0);
  await expect(button(page, "Página siguiente")).toBeFocused();
});

test("session retirement removes the native toast, editor and active read blocker", async ({
  page,
}) => {
  const { write, writes } = await start(page);
  await button(page, "Nueva categoría").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Coffee");
  await button(page, "Crear").click();
  await reply(await write(0), 201, { data: tea });
  await expect(page.locator("dialog:modal [popover]:popover-open")).toHaveCount(
    1,
  );
  let deny!: () => void;
  const gate = new Promise<void>((resolve) => {
    deny = resolve;
  });
  await page.route(sessionUrl, async (route) => {
    await gate;
    await reply(route, 401, error("SESSION_EXPIRED"));
  });
  await holdReads(page);
  await page.evaluate(() =>
    window.dispatchEvent(new Event("visibilitychange")),
  );
  await expect(
    page.locator('dialog[data-ui="loading-modal"]:modal'),
  ).toHaveCount(1);
  deny();
  await expect(page).toHaveURL("/login");
  await expect(page.locator("dialog, [popover], :popover-open")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
  expect(writes).toHaveLength(1);
});
