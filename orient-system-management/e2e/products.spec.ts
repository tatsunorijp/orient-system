import { expect, test, type Page, type Route } from "@playwright/test";
import { apiBaseUrl, reply, sessionDocument, sessionUrl } from "./api";
import { managerCsp } from "./manager-csp";
const base = apiBaseUrl + "/api/v1/admin/";
const id = "715aa502-3805-4b2b-9acd-53ec251462d1";
const key = "8ee7d05f-74ca-4c67-9b14-b758686bbc2d";
const date = "2026-12-01T00:00:00Z";
const product = {
  id,
  version: 1,
  createdAt: date,
  lastUpdatedAt: date,
  sortOrder: 100,
  name: "Green tea",
  description: null,
  subtitle: "Hot",
  categoryId: null,
  categoryName: null,
  menu: { isEnabled: true, isAvailable: true },
  salePrice: 0,
  purchasePrice: 3000,
  inventory: { isEnabled: true, unit: "kg", stockQuantity: 0, minimumStock: 1 },
  stockStatus: "out_of_stock",
  imageKey: null,
  imageUrl: null,
};
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true });
const idle = (p: Page) =>
  expect(p.locator("[data-ui=loading-modal]")).toHaveCount(0);

async function start(page: Page) {
  const calls: Route[] = [];
  const rows = Array.from({ length: 14 }, (_, i) =>
    i === 0
      ? product
      : {
          ...product,
          id: crypto.randomUUID(),
          name: [
            "Jasmine tea",
            "Sparkling water",
            "Rice",
            "Miso soup",
            "Apple juice",
            "Ginger",
            "Lemonade",
            "Sea salt",
            "Coffee",
            "Milk",
            "Mint",
            "Peaches",
            "Mineral water",
          ][i - 1],
          menu: i % 3 ? { isEnabled: true, isAvailable: i % 2 === 0 } : null,
          inventory:
            i % 4
              ? { ...product.inventory, stockQuantity: i === 1 ? 1 : 3.001 }
              : null,
          stockStatus:
            i % 4 ? (i === 1 ? "low_stock" : "in_stock") : "not_tracked",
          salePrice: i % 3 ? 11000 : null,
        },
  );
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
  await page.route(sessionUrl, (route) => reply(route, 200, sessionDocument()));
  await page.route(base + "categories?**", (route) =>
    reply(route, 200, {
      data: [],
      pagination: { offset: 0, limit: 50, total: 0 },
    }),
  );
  await page.route(base + "products**", (route) => {
    if (
      route.request().method() !== "GET" ||
      route.request().url().includes("products/")
    ) {
      calls.push(route);
      return;
    }
    const params = new URL(route.request().url()).searchParams;
    const offset = Number(params.get("offset")),
      limit = Number(params.get("limit"));
    return reply(route, 200, {
      data: rows.slice(offset, offset + limit),
      pagination: { offset, total: rows.length, limit },
    });
  });
  // The production CSP permits blob: images but forbids fetching blob: URLs.
  await page.addInitScript(() => {
    const create = URL.createObjectURL;
    URL.createObjectURL = (source) => {
      if (source instanceof Blob)
        Object.assign(window, {
          lastImage: { type: source.type, size: source.size },
        });
      return create(source);
    };
  });
  await page.route(apiBaseUrl + "/api/v1/admin/menu", (route) =>
    reply(route, 200, {
      data: { orderVersion: 1, categories: [], products: [] },
    }),
  );
  await page.goto("/products");
  await page.getByRole("tab", { name: "Todos los productos" }).click();
  await page.getByRole("table").waitFor();
  await idle(page);
  await page.evaluate(() => document.fonts.ready);
  return { calls };
}
for (const theme of ["light", "dark"] as const) {
  test(
    "repairs an undecodable private preview locally in " + theme,
    async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 320, height: 720 });
      const { calls } = await start(page);
      const media: Route[] = [];
      await page.route(base + "media**", (route) => {
        media.push(route);
      });
      await button(page, "Editar Green tea").click();
      await expect.poll(() => calls.length).toBe(1);
      const detail = calls[0];
      if (!detail) throw Error();
      await reply(detail, 200, {
        data: {
          ...product,
          imageKey: key,
          imageUrl: apiBaseUrl + "/api/v1/public/media/" + key,
        },
      });
      const picker = page.locator("input[type=file]");
      const remove = button(page, "Quitar imagen");
      await expect(page.getByText("Cargando imagen…")).toBeVisible();
      await idle(page);
      await expect(picker).toBeEnabled();
      await expect(remove).toBeEnabled();
      await expect.poll(() => media.length).toBe(1);
      const preview = media[0];
      if (!preview) throw Error();
      await preview.fulfill({
        status: 200,
        headers: {
          "Access-Control-Allow-Origin": new URL(page.url()).origin,
          "Access-Control-Allow-Credentials": "true",
        },
        contentType: "image/png",
        body: "invalid image",
      });
      const error = page.getByText("No se pudo cargar la imagen.");
      await expect(error).toBeVisible();
      await expect(button(page, "Guardar cambios")).toBeDisabled();
      await error.evaluate((node) => node.scrollIntoView({ block: "center" }));
      await expect(button(page, "Reintentar")).toBeInViewport();
      await expect(remove).toBeInViewport();
      await remove.focus();
      await page.screenshot({
        path: info.outputPath("preview-" + theme + ".png"),
      });
      await remove.press("Space");
      await expect(picker).toBeFocused();
      await expect(button(page, "Guardar cambios")).toBeEnabled();
      await button(page, "Restaurar imagen original").click();
      await expect.poll(() => media.length).toBe(2);
      const restored = media[1];
      if (!restored) throw Error();
      await reply(restored, 503, {
        error: {
          code: "SERVICE_UNAVAILABLE",
          requestId: id,
          message: "Unavailable",
        },
      });
      await expect(error).toBeVisible();
      await choose(page, "image/png", 64, 32);
      expect(await inspect(page)).toMatchObject({ width: 64, height: 32 });
      await expect(error).toHaveCount(0);
      await button(page, "Cancelar").click();
      expect(
        [...calls, ...media].map((route) => route.request().method()),
      ).toEqual(["GET", "GET", "GET"]);
    },
  );

  test(
    "product rows, responsive overflow, detail controls and stock validation in " +
      theme,
    async ({ page }, info) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 1440, height: 900 });
      const { calls } = await start(page);
      const region = page.getByRole("region", { name: "Todos los productos" });
      await expect(region.getByRole("columnheader")).toHaveText([
        "Producto",
        "Categoría",
        "Precio de venta",
        "Stock",
        "Disponibilidad en menú",
        "Editar",
      ]);
      await expect(region.getByRole("img")).toHaveCount(0);
      await expect(region.getByRole("row").nth(1)).toContainText("G$ 0");
      await expect(region.getByRole("row").nth(1)).toContainText("Sin stock");
      await expect(region.getByRole("row").nth(2)).toContainText("Stock bajo");
      await expect(region.getByRole("switch").first()).toBeChecked();
      expect(calls).toHaveLength(0);
      const capture = (suffix: string) =>
        page.screenshot({
          path: info.outputPath("products-" + theme + "-" + suffix + ".png"),
        });
      await capture("desktop");
      const size = page.getByRole("combobox", { name: "Por página" });
      await size.click();
      await page.getByRole("option", { name: "10", exact: true }).click();
      await idle(page);
      await expect(size).toBeFocused();
      await button(page, "Página siguiente").click();
      await idle(page);
      await expect(button(page, "Página 2")).toBeFocused();
      await button(page, "Página anterior").click();
      await idle(page);
      for (const width of [390, 320]) {
        await page.setViewportSize({ width, height: 720 });
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
        expect(
          await region.evaluate(
            (node) =>
              node.scrollWidth > node.clientWidth &&
              node.scrollHeight === node.clientHeight,
          ),
        ).toBe(true);
        await capture("mobile-" + width);
      }
      await button(page, "Nuevo producto").click();
      const dialog = page.getByRole("dialog", { name: "Nuevo producto" });
      const name = page.getByRole("textbox", { name: "Nombre", exact: true });
      await expect(button(page, "Crear")).toBeDisabled();
      await name.fill("Green tea");
      await expect(button(page, "Crear")).toBeEnabled();
      await dialog.getByRole("switch", { name: "Producto del menú" }).click();
      await expect(button(page, "Crear")).toBeDisabled();
      await dialog
        .getByRole("switch", { name: "Disponible para pedidos" })
        .click();
      await expect(button(page, "Crear")).toBeDisabled();
      await page.getByLabel("Precio de venta (G$)").fill("0");
      await dialog
        .getByRole("switch", { name: "Disponible para pedidos" })
        .click();
      await dialog.getByRole("switch", { name: "Control de stock" }).click();
      await expect(
        dialog.getByText(
          "Producto automáticamente oculto del menú por falta de stock",
        ),
      ).toBeVisible();
      await dialog.getByLabel("Stock actual").fill("1.001");
      await expect(button(page, "Crear")).toBeDisabled();
      await dialog.getByRole("combobox", { name: "Unidad de medida" }).click();
      await page.getByRole("option", { name: "Kilogramo" }).click();
      await expect(button(page, "Crear")).toBeEnabled();
      await dialog.getByLabel("Stock mínimo (opcional)").fill("1,001");
      await expect(
        dialog.getByText("Stock bajo", { exact: true }),
      ).toBeVisible();
      await button(page, "Crear").scrollIntoViewIfNeeded();
      expect(
        await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth),
      ).toBe(true);
      await capture("stock-320");
      await page.setViewportSize({ width: 1440, height: 900 });
      await name.focus();
      await dialog.evaluate((node) => (node.scrollTop = 0));
      await capture("editor");
      await page.keyboard.press("Escape");
      await expect(button(page, "Nuevo producto")).toBeFocused();
    },
  );
}

async function choose(
  page: Page,
  type: string,
  width: number,
  height: number,
  variant = "",
) {
  return page.locator("input[type=file]").evaluate(
    async (node, { type, width, height, variant }) => {
      if (!(node instanceof HTMLInputElement)) throw Error();
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw Error();
      ctx.fillStyle = "red";
      ctx.fillRect(0, 0, width / 2, height);
      if (variant === "noise") {
        const data = ctx.createImageData(width, height);
        let seed = 1;
        for (let i = 0; i < data.data.length; i++) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          data.data[i] = i % 4 === 3 ? 255 : seed >>> 24;
        }
        ctx.putImageData(data, 0, 0);
      }
      const original = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(Error())), type),
      );
      const bytes = new Uint8Array(await original.arrayBuffer());
      let parts: BlobPart[] = [bytes];
      if (variant === "rotate") {
        // EXIF orientation 6 (90 degrees clockwise), little endian TIFF.
        parts = [
          bytes.slice(0, 2),
          new Uint8Array([
            255, 225, 0, 34, 69, 120, 105, 102, 0, 0, 73, 73, 42, 0, 8, 0, 0, 0,
            1, 0, 18, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
          ]),
          bytes.slice(2),
        ];
      }
      if (variant === "giant") new DataView(bytes.buffer).setUint32(16, 8193);
      if (variant === "pixels") {
        new DataView(bytes.buffer).setUint32(16, 8000);
        new DataView(bytes.buffer).setUint32(20, 6000);
      }
      if (variant === "animated")
        parts = [
          bytes.slice(0, 33),
          new Uint8Array([0, 0, 0, 0, 97, 99, 84, 76, 0, 0, 0, 0]),
          bytes.slice(33),
        ];
      if (variant === "oversize")
        parts = [new Uint8Array(20 * 1024 * 1024 + 1)];
      const transfer = new DataTransfer();
      const file = new File(parts, "same-photo", { type });
      transfer.items.add(file);
      node.files = transfer.files;
      node.dispatchEvent(new Event("change", { bubbles: true }));
      return file.size;
    },
    { type, width, height, variant },
  );
}
async function inspect(page: Page) {
  const image = page.getByRole("img", { name: "Imagen del producto" });
  await image.waitFor();
  await idle(page);
  return image.evaluate(async (element) => {
    if (!(element instanceof HTMLImageElement)) throw Error();
    await element.decode();
    const canvas = document.createElement("canvas");
    canvas.width = element.naturalWidth;
    canvas.height = element.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw Error();
    ctx.drawImage(element, 0, 0);
    const blob = Reflect.get(window, "lastImage");
    return {
      width: canvas.width,
      height: canvas.height,
      type: blob.type,
      size: blob.size,
      alpha: ctx.getImageData(canvas.width - 1, 0, 1, 1).data[3],
      top: ctx.getImageData(2, 2, 1, 1).data[0],
      bottom: ctx.getImageData(2, canvas.height - 3, 1, 1).data[0],
    };
  });
}
test("native image preparation preserves geometry, alpha and orientation, bounds resources and releases URLs", async ({
  page,
}, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await start(page);
  await button(page, "Nuevo producto").click();
  await page.evaluate(() => {
    const create = URL.createObjectURL,
      revoke = URL.revokeObjectURL;
    const urls = new Set<string>();
    URL.createObjectURL = (blob) => {
      const src = create(blob);
      urls.add(src);
      return src;
    };
    URL.revokeObjectURL = (src) => {
      urls.delete(src);
      revoke(src);
    };
    const decode = window.createImageBitmap.bind(window),
      close = ImageBitmap.prototype.close;
    let allocated = 0,
      closed = 0;
    window.createImageBitmap = async (
      source: ImageBitmapSource,
      options?: ImageBitmapOptions,
    ) => {
      const bitmap = await decode(source, options);
      allocated++;
      return bitmap;
    };
    ImageBitmap.prototype.close = function () {
      closed++;
      close.call(this);
    };
    Object.assign(window, {
      resources: () => ({ live: urls.size, allocated, closed }),
    });
  });
  const resources = () =>
    page.evaluate(() => Reflect.get(window, "resources")());
  const original = await choose(page, "image/png", 1800, 1200, "noise");
  expect(original).toBeGreaterThan(2097152);
  const optimized = await inspect(page);
  expect(optimized.width).toBeGreaterThanOrEqual(1200);
  expect(optimized.width).toBeLessThanOrEqual(1600);
  expect(optimized.size).toBeLessThanOrEqual(2097152);
  expect(optimized.type).toBe("image/webp");
  await info.attach("encoded-photo.json", {
    body: JSON.stringify({ original, optimized }),
    contentType: "application/json",
  });
  for (const type of ["image/png", "image/webp"]) {
    await choose(page, type, 80, 40);
    await idle(page);
    expect(await inspect(page)).toMatchObject({
      width: 80,
      height: 40,
      alpha: 0,
      type: "image/webp",
    });
  }
  await choose(page, "image/jpeg", 80, 40, "rotate");
  await idle(page);
  const rotated = await inspect(page);
  expect(rotated).toMatchObject({ width: 40, height: 80 });
  expect(rotated.top).toBeGreaterThan(200);
  expect(rotated.bottom).toBeLessThan(25);
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.toBlob;
    HTMLCanvasElement.prototype.toBlob = function (callback, type, quality) {
      original.call(
        this,
        callback,
        type === "image/webp" ? "image/png" : type,
        quality,
      );
    };
  });
  await choose(page, "image/jpeg", 96, 48);
  await idle(page);
  expect(await inspect(page)).toMatchObject({ type: "image/jpeg", width: 96 });
  await choose(page, "image/png", 100, 60);
  await idle(page);
  expect(await inspect(page)).toMatchObject({ type: "image/png", alpha: 0 });
  await page.screenshot({
    path: info.outputPath("products-optimized-mobile.png"),
  });
  const before = await resources();
  expect(before.live).toBe(1);
  expect(before.closed).toBe(before.allocated);
  for (const variant of ["giant", "pixels", "animated", "oversize"]) {
    await choose(page, "image/png", 32, 32, variant);
    await idle(page);
    await expect(page.getByText(/Elegí una imagen fija/)).toBeVisible();
  }
  await page.locator("input[type=file]").setInputFiles({
    name: "image.heic",
    mimeType: "image/heic",
    buffer: Buffer.from("invalid"),
  });
  await idle(page);
  expect(await resources()).toEqual(before);
  await button(page, "Quitar imagen").click();
  expect((await resources()).live).toBe(0);
  await choose(page, "image/png", 100, 60);
  await inspect(page);
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await resources()).live).toBe(0);
});
test("keeps one native blocker through upload, save and current detail, then privately previews the saved bytes", async ({
  page,
}, info) => {
  const { calls } = await start(page);
  const uploads: Route[] = [];
  await page.route(base + "media**", (route) => {
    uploads.push(route);
  });
  await button(page, "Nuevo producto").click();
  await page.getByLabel("Nombre", { exact: true }).fill("Tea");
  await choose(page, "image/png", 440, 220);
  const result = await inspect(page);
  await button(page, "Crear").click();
  const loading = page.locator('[data-ui="loading-modal"]:modal');
  await expect(loading).toHaveCount(1);
  const owner = await loading.elementHandle();
  await expect.poll(() => uploads.length).toBe(1);
  const upload = uploads[0];
  if (!upload) throw Error();
  const request = upload.request();
  const form = await new Response(
    new Uint8Array(request.postDataBuffer() ?? []),
    { headers: { "Content-Type": request.headers()["content-type"] ?? "" } },
  ).formData();
  expect([...form.keys()]).toEqual(["file"]);
  const file = form.get("file");
  if (!file || typeof file === "string") throw Error();
  expect(file.size).toBe(result.size);
  expect(file.type).toBe(result.type);
  const url = apiBaseUrl + "/api/v1/public/media/" + key;
  await reply(upload, 201, {
    data: { key, url, contentType: file.type, sizeBytes: file.size },
  });
  await expect.poll(() => calls.length).toBe(1);
  const save = calls[0];
  if (!save) throw Error();
  expect(save.request().postDataJSON()).toEqual({ name: "Tea", imageKey: key });
  expect(await request.headerValue("Idempotency-Key")).not.toBe(
    await save.request().headerValue("Idempotency-Key"),
  );
  const row = { ...product, name: "Tea", imageUrl: url, imageKey: key };
  await reply(save, 201, { data: row });
  await expect.poll(() => calls.length).toBe(2);
  const read = calls[1];
  if (!read) throw Error();
  expect(read.request().method()).toBe("GET");
  expect(
    await owner?.evaluate((node) => node.isConnected && node.matches(":modal")),
  ).toBe(true);
  await reply(read, 200, { data: { ...row, name: "Fresh tea", version: 2 } });
  await expect(page.getByText("Producto creado.")).toBeVisible();
  await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue(
    "Fresh tea",
  );
  await expect(button(page, "Guardar cambios")).toBeDisabled();
  await expect.poll(() => uploads.length).toBe(2);
  const preview = uploads[1];
  if (!preview) throw Error();
  expect(preview.request().url()).toBe(base + "media/" + key);
  await idle(page);
  await preview.fulfill({
    status: 200,
    headers: {
      "Access-Control-Allow-Origin": new URL(page.url()).origin,
      "Access-Control-Allow-Credentials": "true",
    },
    body: Buffer.from(await file.arrayBuffer()),
    contentType: file.type,
  });
  expect(await inspect(page)).toEqual(result);
  await expect(page.locator("dialog [popover]:popover-open")).toBeVisible();
  await page.screenshot({ path: info.outputPath("products-success.png") });
});
