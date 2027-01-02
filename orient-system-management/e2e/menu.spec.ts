import { expect, test, type Page, type Route } from "@playwright/test";
import { apiBaseUrl, reply, sessionDocument, sessionUrl } from "./api";

const api = apiBaseUrl + "/api/v1/admin/";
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
  ...base,
  id: crypto.randomUUID(),
  name: "Specials",
  sortOrder: 200,
  productCount: 0,
};
const tea = {
  ...base,
  id: crypto.randomUUID(),
  name: "Té verde",
  subtitle: "Fresh leaves",
  categoryId: group.id,
  categoryName: group.name,
  menu: { isEnabled: true, isAvailable: true },
  salePrice: 0,
  purchasePrice: 40,
  inventory: {
    isEnabled: true,
    stockQuantity: 0,
    minimumStock: 1,
    unit: "unit",
  },
  stockStatus: "out_of_stock",
  imageKey: null,
  imageUrl: null,
};
const water = {
  ...tea,
  id: crypto.randomUUID(),
  name: "Water",
  sortOrder: 200,
  salePrice: 12000,
  subtitle: null,
  menu: { isEnabled: true, isAvailable: false },
  inventory: { ...tea.inventory, stockQuantity: 1 },
  stockStatus: "low_stock",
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
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
async function start(page: Page) {
  const writes: Route[] = [];
  let reads = 0;
  await page.route("**/config.json", (route) =>
    route.fulfill({ json: { apiBaseUrl } }),
  );
  await page.route(sessionUrl, (route) => reply(route, 200, sessionDocument()));
  await page.route(api + "**", (route) => {
    const request = route.request();
    if (request.url() === sessionUrl) return route.fallback();
    if (request.method() !== "GET") {
      writes.push(route);
      return;
    }
    expect(request.url()).toBe(api + "menu");
    reads++;
    return reply(route, 200, { data });
  });
  await page.goto("/products");
  await button(page, "Editar Té verde").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { writes, reads: () => reads };
}
for (const theme of ["light", "dark"] as const) {
  test(
    "menu counts, keyboard, pointer and full order in " + theme,
    async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 1440, height: 900 });
      const { writes, reads } = await start(page);
      const groups = page.locator(".menu-groups > section");
      await expect(groups).toHaveCount(3);
      const row = page.getByRole("group", { name: "Té verde" });
      await expect(row.locator(".menu-field").first()).toHaveCSS(
        "position",
        "absolute",
      );
      const accessible = await row.ariaSnapshot();
      expect(accessible).toMatch(/Precio de venta[\s\S]*G\$ 0/);
      expect(accessible).toMatch(/Stock[\s\S]*0 u\.[\s\S]*Sin stock/);
      expect(accessible).toContain("Disponibilidad en menú");
      await expect(
        page.getByRole("switch", { name: /Water/ }),
      ).not.toBeChecked();
      await expect(groups.first()).toContainText("2 productos");
      await expect(groups.first()).toContainText("G$ 0");
      await expect(groups.first().getByText("Stock bajo")).toBeVisible();
      await expect(groups.first().getByText("Sin stock")).toBeVisible();
      await expect(
        page.getByRole("switch", { name: /Té verde/ }),
      ).toBeChecked();
      await expect(
        groups.first().locator("[data-ui=expandable-section] > div").first(),
      ).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(241, 243, 241)" : "rgb(38, 50, 48)",
      );
      await page.screenshot({ path: info.outputPath("menu.png") });
      await page.getByRole("combobox", { name: "Filtrar por estado" }).click();
      await page
        .getByRole("option", { name: "Disponible", exact: true })
        .click();
      await expect(button(page, "Editar Water")).toHaveCount(0);
      await expect(groups.first()).toContainText("2 productos");
      await button(page, "Ordenar menú").click();
      await expect(button(page, "Finalizar ordenación")).toBeFocused();
      await button(page, "Reordenar Water").dragTo(
        button(page, "Reordenar Té verde"),
      );
      await expect(button(page, "Subir Water")).toBeDisabled();
      await button(page, "Reordenar Té verde").dragTo(
        button(page, "Reordenar Other"),
      );
      await expect(button(page, "Subir Té verde")).toBeEnabled();
      await button(page, "Reordenar Specials").dragTo(button(page, "Drinks"));
      await expect(button(page, "Subir Specials")).toBeDisabled();
      const grip = button(page, "Reordenar Water");
      await grip.press("ArrowDown");
      await expect(grip).toBeFocused();
      await expect(page.getByRole("status")).toHaveText(
        "Water, posición 2 de 2",
      );
      await grip.press("ArrowUp");
      await expect(grip).toBeFocused();
      await page.screenshot({ path: info.outputPath("ordering.png") });
      expect(reads()).toBe(1);
      expect(writes).toHaveLength(0);
      await button(page, "Finalizar ordenación").click();
      await expect.poll(() => writes.length).toBe(1);
      const order = writes[0];
      if (!order) throw Error();
      expect(order.request().url()).toBe(api + "menu/order");
      expect(order.request().postDataJSON()).toEqual({
        expectedOrderVersion: 7,
        categories: [
          { categoryId: empty.id, productIds: [] },
          { categoryId: group.id, productIds: [water.id, tea.id] },
          { categoryId: null, productIds: [loose.id] },
        ],
      });
      await reply(order, 200, { data: { orderVersion: 8 } });
      await expect(page.getByText("Orden del menú actualizado.")).toBeVisible();
      await expect(page.locator(".category-toast")).toHaveCSS(
        "position",
        "fixed",
      );
      await expect(button(page, "Editar Water")).toHaveCount(0);
      expect(reads()).toBe(2);
    },
  );
  test(
    "menu creation defaults and native capacity alert in " + theme,
    async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 390, height: 844 });
      const { writes } = await start(page);
      await page
        .getByRole("combobox", { name: "Filtrar por categoría" })
        .click();
      await page.getByRole("option", { name: "Drinks" }).click();
      await button(page, "Nuevo producto").click();
      const editor = page.getByRole("dialog", { name: "Nuevo producto" });
      await expect(
        editor.getByRole("switch", { name: "Producto del menú" }),
      ).toBeChecked();
      await expect(
        editor.getByRole("switch", { name: "Disponible para pedidos" }),
      ).toBeChecked();
      await editor
        .getByRole("textbox", { name: "Nombre", exact: true })
        .fill("New product");
      await editor.getByRole("textbox", { name: /Precio de venta/ }).fill("0");
      await button(page, "Crear").click();
      await expect.poll(() => writes.length).toBe(1);
      const write = writes[0];
      if (!write) throw Error();
      expect(write.request().postDataJSON()).toEqual({
        name: "New product",
        categoryId: group.id,
        salePrice: 0,
        menu: { isEnabled: true, isAvailable: true },
      });
      await reply(write, 422, {
        error: {
          code: "MENU_CAPACITY_EXCEEDED",
          message: "Error",
          requestId: group.id,
        },
      });
      const alert = page.getByRole("dialog", {
        name: "Capacidad máxima del menú",
      });
      await expect(alert.getByRole("button")).toHaveCount(2);
      await expect(alert.getByRole("button", { name: "Cerrar" })).toBeFocused();
      await expect(
        page.locator(
          "[data-ui=loading-modal], [data-ui=inline-alert], .category-toast",
        ),
      ).toHaveCount(0);
      await page.screenshot({ path: info.outputPath("capacity.png") });
      await button(page, "OK").click();
      await expect(
        editor.getByRole("textbox", { name: "Nombre", exact: true }),
      ).toHaveValue("New product");
      expect(
        await editor.evaluate((el) => el.contains(document.activeElement)),
      ).toBe(true);
      expect(writes).toHaveLength(1);
    },
  );
}
test.describe("touch alternatives", () => {
  test.use({ hasTouch: true });
  for (const width of [320, 390]) {
    test("menu remains operable at " + width, async ({ page }, info) => {
      await page.emulateMedia({
        colorScheme: width === 320 ? "dark" : "light",
      });
      await page.setViewportSize({ width, height: 780 });
      const { writes, reads } = await start(page);
      await expect(page.getByText("2 productos")).toBeVisible();
      const fields = page
        .getByRole("group", { name: "Té verde" })
        .locator(".menu-field");
      await expect(fields).toHaveText([
        "Precio de venta",
        "Stock",
        "Disponibilidad en menú",
      ]);
      for (const field of await fields.all()) {
        await expect(field).toBeVisible();
        await expect(field).toHaveCSS("position", "static");
      }
      await page.screenshot({
        path: info.outputPath("mobile.png"),
        fullPage: true,
      });
      await button(page, "Ordenar menú").tap();
      await button(page, "Bajar Drinks").tap();
      await expect(button(page, "Reordenar Drinks")).toBeFocused();
      await button(page, "Subir Water").tap();
      await expect(button(page, "Subir Water")).toBeDisabled();
      await page.screenshot({
        path: info.outputPath("mobile-order.png"),
        fullPage: true,
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(width);
      expect(
        await page
          .locator(".menu-groups > section, .menu-sort-row")
          .evaluateAll((nodes) =>
            nodes.every((n) => n.scrollWidth <= n.clientWidth),
          ),
      ).toBe(true);
      await button(page, "Cancelar").tap();
      await expect(button(page, "Editar Water")).toBeVisible();
      expect(writes).toHaveLength(0);
      expect(reads()).toBe(1);
    });
  }
});

function picture(key: string) {
  return {
    imageKey: key,
    imageUrl: apiBaseUrl + "/api/v1/public/media/" + key,
  };
}

async function media(page: Page, products: object[]) {
  const requests: Route[] = [];
  await page.route("**/config.json", (route) =>
    route.fulfill({ json: { apiBaseUrl } }),
  );
  await page.route(sessionUrl, (route) => reply(route, 200, sessionDocument()));
  await page.route(api + "menu", (route) =>
    reply(route, 200, { data: { ...data, products } }),
  );
  await page.route(api + "media/*", (route) => {
    requests.push(route);
  });
  await page.goto("/products");
  return requests;
}

function requestAt(requests: Route[], index: number) {
  const route = requests[index];
  if (!route) throw Error("Missing private preview request");
  return route;
}

async function sendImage(route: Route, corrupt = false) {
  await route.fulfill({
    body: corrupt
      ? "invalid"
      : Buffer.from(
          "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
          "base64",
        ),
    contentType: "image/png",
    headers: {
      "Access-Control-Allow-Origin": new URL(route.request().frame().url())
        .origin,
      "Access-Control-Allow-Credentials": "true",
    },
  });
}

for (const theme of ["light", "dark"] as const) {
  test(
    "private images stay nonblocking in both menu modes in " + theme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({
        width: theme === "light" ? 1440 : 390,
        height: 900,
      });
      const requests = await media(page, [
        { ...tea, ...picture("a.png") },
        { ...water, ...picture("b.png") },
        { ...loose, ...picture("c.png") },
      ]);
      const tiles = page.locator(".menu-item [data-ui=image]");
      const busy = page.locator("[data-ui=loading-modal]");
      await expect.poll(() => requests.length).toBe(2);
      await expect(tiles.first()).toHaveAttribute("data-state", "loading");
      await expect(busy).toHaveCount(0);
      await expect(button(page, "Editar Water")).toBeEnabled();
      await expect(page.getByRole("switch", { name: /Water/ })).toBeEnabled();
      await page.getByRole("searchbox").fill("Tea");
      await page.getByRole("searchbox").clear();
      await Promise.all(requests.map((route) => sendImage(route)));
      await expect(tiles.locator("img")).toHaveCount(2);
      expect(requests.map((r) => r.request().url()).sort()).toEqual([
        api + "media/a.png",
        api + "media/b.png",
      ]);
      await button(page, "Sin categoría").click();
      await expect.poll(() => requests.length).toBe(3);
      await sendImage(requestAt(requests, 2), true);
      await expect(tiles.last()).toHaveAttribute("data-state", "error");
      await expect(
        page.locator("[role=alert], [role=dialog], .category-toast"),
      ).toHaveCount(0);
      await button(page, "Ordenar menú").click();
      await expect.poll(() => requests.length).toBeGreaterThan(3);
      await expect(busy).toHaveCount(0);
      await expect(tiles.first()).toHaveCSS("width", "40px");
      await button(page, "Bajar Té verde").click();
      await expect(button(page, "Reordenar Té verde")).toBeFocused();
      await button(page, "Cancelar").click();
      await expect(button(page, "Editar Té verde")).toBeEnabled();
      await expect(busy).toHaveCount(0);
    },
  );
}

test("a full menu only retains nearby images and frees slots after errors and scrolling", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const products = Array.from({ length: 1498 }, (_, i) => ({
    ...tea,
    id: crypto.randomUUID(),
    sortOrder: i + 1,
    name: "Item " + i,
    ...picture(i + ".png"),
  }));
  const requests = await media(page, products);
  await expect.poll(() => requests.length).toBe(4);
  const tiles = page.locator(".menu-item [data-ui=image]");
  await expect(tiles).toHaveCount(1498);
  expect(requests).toHaveLength(4);
  await reply(requestAt(requests, 0), 404, {
    error: { code: "NOT_FOUND", message: "Missing", requestId: group.id },
  });
  await expect.poll(() => requests.length).toBe(5);
  await expect(page.locator("[data-state=error]")).toHaveCount(1);
  await sendImage(requestAt(requests, 1));
  await expect(tiles.locator("img")).toHaveCount(1);
  await expect.poll(() => requests.length).toBe(6);
  await tiles.last().scrollIntoViewIfNeeded();
  await expect.poll(() => requests.length).toBe(10);
  await expect(tiles.locator("img")).toHaveCount(0);
  for (const route of requests.slice(6))
    expect(route.request().url()).toMatch(/14[89]\d\.png$/);
  await button(page, "Drinks").click();
  await expect(tiles).toHaveCount(0);
  await expect(page.locator("[data-ui=loading-modal]")).toHaveCount(0);
});
