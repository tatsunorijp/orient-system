import { expect, test, type Page } from "@playwright/test";
import { fixtureURL, updateCaller } from "./caller";
import { managerCsp } from "./manager-csp";
import { color, contrast, story } from "./storybook";

async function fits(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}

for (const theme of ["light", "dark"]) {
  const light = theme === "light";
  const control = light ? "rgb(255, 255, 255)" : "rgb(24, 37, 38)";
  const muted = light ? "rgb(69, 98, 99)" : "rgb(189, 208, 202)";
  const soft = light ? "rgb(241, 243, 241)" : "rgb(38, 50, 48)";
  const error = light ? "rgb(152, 41, 67)" : "rgb(255, 147, 167)";

  test(
    "multiline and numeric text stay editable at narrow width in " + theme,
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 640 });
      await story(page, "controls-inputs--fields", theme);
      await expect(
        page.getByLabel("Focused password", { exact: true }),
      ).toBeFocused();
      const search = page.getByRole("searchbox", { name: "Search" });
      await search.fill("Example");
      await expect(search).toHaveCSS("height", "44px");
      const amount = page.getByRole("textbox", { name: "Medida" });
      await expect(amount).toHaveAttribute("inputmode", "decimal");
      await amount.fill("001.");
      await expect(amount).toHaveValue("001.");
      await amount.clear();
      await expect(amount).toHaveValue("");
      await amount.press("Tab");
      const notes = page.getByRole("textbox", { name: "Notas" });
      await expect(notes).toBeFocused();
      await expect(notes).toHaveCSS("outline-width", "2px");
      await expect(notes).toHaveCSS("height", "76px");
      await expect(notes).toHaveCSS("resize", "vertical");
      await expect(notes).toHaveCSS("padding", "10px 12px");
      await expect(notes).toHaveCSS("background-color", control);
      await expect(notes).toHaveCSS("line-height", "20px");
      await notes.fill("a".repeat(160) + "\nfin");
      expect(
        await notes.evaluate(
          (node) =>
            node.scrollHeight > node.clientHeight &&
            node.scrollWidth <= node.clientWidth,
        ),
      ).toBe(true);
      await expect(page.getByLabel("Resumen")).toHaveCSS("border-color", error);
      await expect(page.getByLabel("Lectura")).toHaveCSS(
        "background-color",
        soft,
      );
      await expect(page.getByLabel("Inactivo")).toBeDisabled();
      await fits(page);
    },
  );

  test(
    "inline messages and empty states match both orientations in " + theme,
    async ({ page }) => {
      await story(page, "feedback--inline-alerts", theme);
      const notes = page.getByRole("note");
      await expect(notes).toHaveCount(3);
      const warning = notes.nth(1);
      await expect(warning).toHaveCSS("gap", "8px");
      await expect(warning).toHaveCSS("align-items", "center");
      await expect(warning).toHaveCSS("font-size", "12px");
      await expect(warning).toHaveCSS("font-weight", "600");
      await expect(warning).toHaveCSS("line-height", "18px");
      await expect(warning.locator("svg")).toHaveCSS("width", "16px");
      await expect(warning).toHaveCSS(
        "color",
        light ? "rgb(148, 98, 0)" : "rgb(255, 210, 103)",
      );
      await expect(notes.first()).toHaveCSS("color", error);
      await expect(notes.last()).toHaveCSS("color", error);
      for (const note of await notes.all()) {
        expect(contrast(await color(note), control)).toBeGreaterThanOrEqual(
          4.5,
        );
      }
      await page.setViewportSize({ width: 320, height: 480 });
      expect(
        await warning.evaluate((node) => node.clientHeight),
      ).toBeGreaterThan(20);
      await fits(page);
      await story(page, "feedback--toasts", theme);
      await expect(page.getByRole("status")).toContainText("Changes saved");
      await expect(page.getByRole("alert")).toContainText("Unable to save");
      await page.getByRole("button", { name: "Dismiss error" }).press("Enter");
      await expect(page.getByRole("alert")).toHaveCount(0);
      await story(page, "feedback--empty-states", theme);
      await expect(notes.first()).toHaveCSS("flex-direction", "row");
      await expect(notes.first()).toHaveCSS("height", "56px");
      await expect(notes.first().locator("svg")).toHaveCSS("width", "24px");
      await expect(notes.nth(1)).toHaveCSS("flex-direction", "column");
      await expect(notes.nth(1)).toHaveCSS("height", "104px");
      await expect(notes.first().locator("p")).toHaveCSS("color", muted);
      await notes
        .first()
        .locator("p")
        .evaluate((node) => (node.textContent = "x".repeat(200)));
      await fits(page);
    },
  );

  test(
    "disclosure, grip and disabled tabs preserve keyboard behavior in " + theme,
    async ({ page }) => {
      await story(page, "navigation--disclosure", theme);
      const trigger = page.getByRole("button", {
        name: "Información adicional",
      });
      await expect(trigger).toHaveCSS("font-size", "18px");
      const content = page.getByText("Detalles de la sección.");
      await expect(content).toBeHidden();
      await trigger.press("Enter");
      await expect(content).toBeVisible();
      await expect(trigger).toBeFocused();
      await expect(trigger).toHaveCSS("outline-width", "2px");
      await trigger.press("Tab");
      await page.keyboard.press("Space");
      await expect(
        page.getByRole("button", { name: "Fijar sección" }),
      ).toHaveAttribute("aria-pressed", "true");
      await expect(trigger).toHaveAttribute("aria-expanded", "true");
      await trigger.press("Space");
      await expect(content).toBeHidden();
      await page.setViewportSize({ width: 320, height: 480 });
      await fits(page);
      await story(page, "controls-actions--icons", theme);
      const grip = page
        .getByText("GripVertical", { exact: true })
        .locator("svg");
      await expect(grip.locator("circle")).toHaveCount(6);
      await expect(grip).toHaveAttribute("aria-hidden", "true");
      await expect(grip).toHaveCSS("fill", await color(grip));
      await expect(page.getByText("Package", { exact: true })).toBeVisible();
      await story(page, "controls-inputs--navigation", theme);
      await expect(page.getByRole("tab", { name: "History" })).toBeDisabled();
      await page.getByRole("tab", { name: "Availability" }).press("ArrowRight");
      await expect(
        page.getByRole("tab", { selected: true, name: "Details" }),
      ).toBeFocused();
      await fits(page);
    },
  );

  test(
    "image picker handles cancel, replacement, reselection and removal in " +
      theme,
    async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 480 });
      // Storybook has its own runtime scripts. Apply the exact Manager image directive.
      const images = managerCsp()
        .split(/;\s*/)
        .find((rule) => rule.startsWith("img-src "));
      if (!images) throw new Error("Missing Manager image policy");
      await page.route("**/iframe.html?*", async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          headers: { ...response.headers(), "Content-Security-Policy": images },
        });
      });
      const response = await story(
        page,
        "controls-image-upload-field--interactive",
        theme,
      );
      expect(response?.headers()["content-security-policy"]).toBe(
        "img-src 'self' blob:",
      );
      const file = page.getByLabel("Cargar imagen", { exact: true });
      await expect(file).toHaveAccessibleName("Imagen Cargar imagen");
      await expect(file).toHaveAccessibleDescription(
        "Elegí una imagen de tu dispositivo.",
      );
      await file.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      await expect(file).toBeFocused();
      await expect(file.locator("..")).toHaveCSS("outline-width", "2px");
      await expect(file.locator("..")).toHaveCSS("height", "36px");
      const requests: string[] = [];
      page.on("request", (request) => {
        if (["fetch", "xhr"].includes(request.resourceType()))
          requests.push(request.url());
      });
      const sample = {
        name: "sample.svg",
        mimeType: "image/svg+xml",
        buffer: Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><circle cx="4" cy="4" r="3"/></svg>',
        ),
      };
      const chooser = page.waitForEvent("filechooser");
      await file.press("Enter");
      await (await chooser).setFiles(sample);
      const preview = page.getByRole("img");
      async function expectDecoded() {
        expect(
          await preview.evaluate(async (image: HTMLImageElement) => {
            await image.decode();
            return image.naturalWidth;
          }),
        ).toBe(8);
      }
      await expect(preview).toHaveAccessibleName("sample.svg");
      await expectDecoded();
      await expect(preview).toHaveCSS("width", "64px");
      await expect(preview).toHaveCSS("height", "64px");
      const first = await preview.getAttribute("src");
      expect(first).toMatch(/^blob:/);
      await file.dispatchEvent("cancel");
      await expect(preview).toHaveAttribute("src", String(first));
      await file.setInputFiles(sample);
      await expect(preview).not.toHaveAttribute("src", String(first));
      await expectDecoded();
      await file.setInputFiles({ ...sample, name: "next.svg" });
      await expect(preview).toHaveAccessibleName("next.svg");
      await expectDecoded();
      await page.getByRole("button", { name: "Quitar imagen" }).press("Space");
      await expect(file).toBeFocused();
      await expect(preview).toHaveCount(0);
      expect(requests).toEqual([]);
      await fits(page);
      await story(page, "controls-image-upload-field--error", theme);
      await expect(file).toHaveAccessibleDescription(
        "No se pudo usar esta imagen.",
      );
      await expect(file).toHaveAttribute("aria-invalid", "true");
      await story(page, "controls-image-upload-field--disabled", theme);
      await expect(file).toBeDisabled();
    },
  );

  test(
    "pagination wraps and selects bounded pages and sizes in " + theme,
    async ({ page }) => {
      await story(page, "navigation--pages", theme);
      const nav = page.getByRole("navigation", { name: "Paginación" });
      const current = nav.locator('[aria-current="page"]');
      const previous = nav.getByRole("button", { name: "Página anterior" });
      const next = nav.getByRole("button", { name: "Página siguiente" });
      await expect(previous).toBeDisabled();
      await expect(current).toHaveCSS("height", "36px");
      await expect(current).toHaveCSS("background-color", "rgb(0, 123, 126)");
      await next.press("Enter");
      await expect(current).toHaveAccessibleName("Página 2");
      await expect(next).toBeFocused();
      await page.keyboard.press("Space");
      await expect(current).toHaveAccessibleName("Página 3");
      await expect(next).toBeFocused();
      await previous.press("Enter");
      await expect(previous).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(previous).toBeDisabled();
      await expect(current).toHaveAccessibleName("Página 1");
      await expect(current).toBeFocused();
      await nav.getByRole("button", { name: "Página 124" }).click();
      await expect(next).toBeDisabled();
      await previous.press("Space");
      await expect(current).toHaveAccessibleName("Página 123");
      await expect(previous).toBeFocused();
      await next.press("Enter");
      await expect(next).toBeDisabled();
      await expect(current).toHaveAccessibleName("Página 124");
      await expect(current).toBeFocused();
      const sizes = nav.getByRole("combobox", { name: "Por página" });
      await expect(sizes).toHaveCSS("width", "76px");
      await sizes.press("Enter");
      await expect(page.getByRole("option")).toHaveText(["10", "25", "50"]);
      await page.keyboard.press("End");
      await page.keyboard.press("Enter");
      await expect(sizes).toHaveText("50");
      await expect(sizes).toBeFocused();
      await expect(current).toHaveAccessibleName("Página 1");
      await page.setViewportSize({ width: 320, height: 480 });
      await nav.getByRole("button", { name: "Página 25" }).click();
      await expect(current).toBeInViewport({ ratio: 1 });
      await fits(page);
    },
  );

  test(
    "native table confines overflow and keeps actions reachable in " + theme,
    async ({ page }) => {
      await story(page, "table--rows", theme);
      const region = page.getByRole("region", { name: "Elementos" });
      const table = page.getByRole("table", { name: "Elementos" });
      await expect(region).toHaveCSS("border-radius", "16px");
      await expect(region).toHaveCSS("background-color", control);
      const header = table.getByRole("columnheader", { name: "Cantidad" });
      await expect(header).toHaveCSS("background-color", soft);
      await expect(header).toHaveCSS("height", "44px");
      await expect(header).toHaveCSS("text-align", "end");
      await expect(table.getByRole("cell", { name: "24" })).toHaveCSS(
        "text-align",
        "end",
      );
      await expect(
        table.getByRole("columnheader", { name: "Acción" }),
      ).toHaveCSS("text-align", "center");
      await expect(table.getByRole("row").last()).toHaveCSS("height", "72px");
      await page.setViewportSize({ width: 320, height: 480 });
      await table
        .getByRole("rowheader")
        .first()
        .evaluate((node) => (node.textContent = "x".repeat(200)));
      expect(
        await region.evaluate((node) => node.scrollWidth > node.clientWidth),
      ).toBe(true);
      await region.press("Tab");
      const action = table.getByRole("button", { name: "Marcar muestra" });
      await expect(action).toBeFocused();
      await expect(action).toBeInViewport({ ratio: 1 });
      await page.keyboard.press("Enter");
      await expect(action).toHaveAttribute("aria-pressed", "true");
      await fits(page);
      await story(page, "table--empty", theme);
      await expect(table.getByRole("cell")).toHaveAttribute("colspan", "4");
      await fits(page);
    },
  );
}

test("pagination waits for controlled updates and respects a later focus choice", async ({
  page,
}) => {
  await page.goto(fixtureURL + "?pages");
  const next = page.getByRole("button", { name: "Next" });
  const current = page.locator('[aria-current="page"]');
  await next.press("Space");
  await expect(page.locator("output")).toHaveText("3");
  await expect(current).toHaveAccessibleName("Page 2");
  await expect(next).toBeFocused();
  await updateCaller(page, "Accept");
  await expect(next).toBeDisabled();
  await expect(current).toHaveAccessibleName("Page 3");
  await expect(current).toBeFocused();
  const previous = page.getByRole("button", { name: "Previous" });
  await previous.press("Enter");
  await updateCaller(page, "Accept");
  await expect(previous).toBeFocused();
  await previous.press("Enter");
  const size = page.getByRole("combobox");
  await page.keyboard.press("Shift+Tab");
  await expect(size).toBeFocused();
  await updateCaller(page, "Accept");
  await expect(previous).toBeDisabled();
  await expect(current).toHaveAccessibleName("Page 1");
  await expect(size).toBeFocused();
});

test("pagination keeps a usable focus target as totals and size change", async ({
  page,
}) => {
  await page.goto(fixtureURL + "?pages");
  const next = page.getByRole("button", { name: "Next" });
  const current = page.locator('[aria-current="page"]');
  await next.focus();
  await updateCaller(page, "Reduce total");
  await expect(next).toBeDisabled();
  await expect(current).toHaveAccessibleName("Page 2");
  await expect(current).toBeFocused();
  await updateCaller(page, "Increase size");
  await expect(current).toHaveAccessibleName("Page 1");
  await expect(current).toBeFocused();
  await expect(page.locator("output")).toHaveText("2");
});
