import { expect, test, type Page } from "@playwright/test";

async function show(
  page: Page,
  story: "states" | "interactive" | "layout",
  theme = "light",
) {
  await page.goto(
    "http://127.0.0.1:4174/iframe.html?viewMode=story&id=controls-select--" +
      story +
      "&globals=theme:" +
      theme,
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

for (const theme of ["light", "dark"]) {
  test("Select variants in " + theme + " mode", async ({ page }) => {
    const light = theme === "light";
    const control = light ? "rgb(255, 255, 255)" : "rgb(24, 37, 38)";
    const muted = light ? "rgb(69, 98, 99)" : "rgb(189, 208, 202)";
    const error = light ? "rgb(152, 41, 67)" : "rgb(255, 147, 167)";
    await show(page, "states", theme);
    const field = page.getByRole("combobox", { name: "Placeholder" });
    const open = page.getByRole("combobox", { name: "Open" });
    await expect(open).toHaveAttribute("aria-expanded", "true");
    await expect(field).toHaveCSS("height", "44px");
    await expect(field).toHaveCSS("border-radius", "10px");
    await expect(field).toHaveCSS("background-color", control);
    await expect(field).toHaveCSS(
      "border-color",
      light ? "rgb(112, 132, 132)" : "rgb(139, 163, 159)",
    );
    await expect(field.getByText("Choose a category")).toHaveCSS(
      "color",
      muted,
    );
    await expect(page.getByRole("combobox", { name: "Selected" })).toHaveText(
      "Breakfast",
    );
    const disabled = page.getByRole("combobox", { name: "Disabled" });
    await expect(disabled).toBeDisabled();
    await expect(disabled).toHaveCSS(
      "background-color",
      light ? "rgb(241, 243, 241)" : "rgb(38, 50, 48)",
    );
    await expect(
      page.getByRole("combobox", { name: "Empty list" }),
    ).toBeDisabled();
    const list = page.getByRole("listbox");
    await expect(list).toBeVisible();
    await expect(list).toHaveCSS("height", "180px");
    await expect(list).toHaveCSS("background-color", control);
    const selected = list.getByRole("option", { selected: true });
    await expect(selected).toHaveCSS(
      "background-color",
      light ? "rgb(229, 242, 242)" : "rgb(32, 68, 62)",
    );
    await expect(selected).toHaveCSS(
      "color",
      light ? "rgb(0, 92, 95)" : "rgb(144, 229, 223)",
    );
    await expect(selected.locator("svg")).toHaveCount(1);
    await list.getByRole("option", { name: "Sides" }).click();
    await expect(open).toBeFocused();
    await expect(open).toHaveText("Sides");
    const invalid = page.getByRole("combobox", { name: "Error" });
    await expect(invalid).toHaveAccessibleDescription("Choose a category.");
    await invalid.click();
    await expect(invalid).toHaveCSS("border-color", error);
    await expect(invalid.locator("svg")).toHaveCount(2);
  });
}

test("Select floats, preserves the form layout and dismisses on Tab", async ({
  page,
}) => {
  await show(page, "interactive");
  const field = page.getByRole("combobox", { name: "Category" });
  const next = page.getByRole("button", { name: "Reset selection" });
  await expect(next).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  const before = await next.boundingBox();
  await field.press("ArrowDown");
  const list = page.getByRole("listbox");
  await expect(list).toBeVisible();
  expect(await next.boundingBox()).toEqual(before);
  const bounds = await field.boundingBox();
  expect(await list.boundingBox()).toMatchObject({
    x: bounds?.x,
    y: (bounds?.y ?? 0) + 50,
    width: bounds?.width,
  });
  await page.keyboard.press("End");
  await page.keyboard.press("Tab");
  await expect(next).toBeFocused();
  await expect(list).toHaveCount(0);
  await expect(field).toHaveText("Choose a category");
  await field.click();
  await page.mouse.click(1, 1);
  await expect(list).toHaveCount(0);
});

test("Select scrolls to the active option and flips near the viewport edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await show(page, "layout");
  const field = page.getByRole("combobox", { name: "Viewport edge" });
  await field.click();
  const list = page.getByRole("listbox");
  await expect(list).toBeInViewport({ ratio: 1 });
  const triggerBox = await field.boundingBox();
  const listBox = await list.boundingBox();
  if (!triggerBox || !listBox) throw new Error("Missing Select geometry");
  expect(listBox.y + listBox.height).toBeCloseTo(triggerBox.y - 6);
  await page.keyboard.press("End");
  await expect(
    page.getByRole("option", { name: "Collection 30" }),
  ).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Enter");
  await expect(field).toHaveText("Collection 30");
  await page.getByRole("combobox", { name: "Narrow field" }).click();
  await page.setViewportSize({ width: 240, height: 400 });
  await expect(list).toBeInViewport({ ratio: 1 });
  expect(
    await list.evaluate((node) => node.scrollWidth <= node.clientWidth),
  ).toBe(true);
});

test("Select stays inside modal focus scope and handles Escape first", async ({
  page,
}) => {
  await show(page, "layout", "dark");
  await page.getByRole("button", { name: "Open dialog" }).click();
  const dialog = page.getByRole("dialog");
  const field = dialog.getByRole("combobox", { name: "Category" });
  await field.press("Space");
  const list = dialog.getByRole("listbox");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(field).toBeFocused();
  await field.click();
  await list.getByRole("option", { name: "Desserts" }).click();
  await expect(field).toHaveText("Desserts");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
