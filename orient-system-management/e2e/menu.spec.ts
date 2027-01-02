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
