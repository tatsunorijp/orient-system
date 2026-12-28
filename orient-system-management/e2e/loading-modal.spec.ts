import { expect, test, type Locator } from "@playwright/test";
import { color, story } from "./storybook";

// Drive the story's external state from the test while the trigger is inert.
async function complete(trigger: Locator) {
  await trigger.evaluate((node: HTMLButtonElement) => node.click());
}

for (const theme of ["light", "dark"]) {
  test(
    "LoadingModal blocks dismissal and restores focus in " + theme,
    async ({ page }) => {
      await story(page, "feedback--loading", theme);
      const trigger = page.getByRole("button", {
        name: "Mostrar indicador",
        includeHidden: true,
      });
      await expect(trigger).toBeVisible();
      const dialog = page.getByRole("dialog", { name: "Procesando solicitud" });
      await expect(dialog).toHaveCount(0);
      const triggerBox = await trigger.boundingBox();
      if (!triggerBox) throw new Error("Missing opener");
      await trigger.press("Enter");
      await expect(dialog).toBeVisible();
      await expect(dialog).toHaveAccessibleDescription(
        "Esto puede tardar unos segundos.",
      );
      await expect(dialog.getByRole("heading")).toBeFocused();
      await expect(dialog.getByRole("button")).toHaveCount(0);
      await expect(dialog.getByRole("status")).toContainText(
        "Procesando solicitud",
      );
      await expect(page.locator("dialog:modal")).toHaveCount(1);
      await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
      await expect(dialog).toHaveCSS("width", "360px");
      await expect(dialog).toHaveCSS("height", "162px");
      await expect(dialog).toHaveCSS("padding", "32px");
      await expect(dialog).toHaveCSS("border-radius", "24px");
      await expect(dialog).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(255, 255, 255)" : "rgb(24, 37, 38)",
      );
      await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "18px");
      await expect(dialog.locator("p")).toHaveCSS("line-height", "20px");
      expect(await color(dialog, "backdrop-filter", "::backdrop")).toBe(
        "blur(4px)",
      );
      const backdrop = await dialog.evaluate((node) => {
        const context = document.createElement("canvas").getContext("2d");
        if (!context) throw new Error("No canvas for color conversion");
        context.fillStyle = getComputedStyle(
          node,
          "::backdrop",
        ).backgroundColor;
        context.fillRect(0, 0, 1, 1);
        return [...context.getImageData(0, 0, 1, 1).data];
      });
      // Canvas unpremultiplies a translucent pixel with 8-bit rounding.
      for (const [channel, expected] of [16, 53, 54, 80].entries()) {
        expect(
          Math.abs(Number(backdrop[channel]) - expected),
        ).toBeLessThanOrEqual(2);
      }
      const ring = dialog.locator("svg");
      await expect(ring).toHaveCSS("width", "40px");
      await expect(ring).toHaveCSS("height", "40px");
      await expect(ring).toHaveCSS("stroke-width", "3px");
      await expect(ring).toHaveCSS("animation-name", "spin");
      await expect(ring.locator("path")).toHaveCSS(
        "stroke",
        theme === "light" ? "rgb(0, 123, 126)" : "rgb(97, 214, 209)",
      );
      await page.mouse.click(triggerBox.x + 8, triggerBox.y + 8);
      await page.keyboard.press("Escape");
      await page.keyboard.press("Tab");
      await page.keyboard.press("Shift+Tab");
      await trigger.evaluate((node) => node.focus());
      await expect(trigger).not.toBeFocused();
      await expect(dialog).toBeVisible();
      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(ring).toHaveCSS("animation-name", "none");
      await page.setViewportSize({ width: 320, height: 480 });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await expect(dialog).toHaveCSS("width", "288px");
      await complete(trigger);
      await expect(trigger).toBeFocused();
      await expect(page.locator("dialog")).toHaveCount(0);
      await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
      await trigger.click();
      await expect(dialog).toBeVisible();
      await complete(trigger);
      await expect(trigger).toBeFocused();
    },
  );
}

test("LoadingModal stacks over a native editor and respects newer dialogs", async ({
  page,
}) => {
  await story(page, "feedback--loading", "dark");
  const opener = page.locator("#storybook-root button");
  await opener.evaluate((button) => {
    const editor = document.createElement("dialog");
    editor.setAttribute("aria-label", "Editor");
    editor.dataset.ui = "modal";
    button.before(editor);
    editor.append(button);
    editor.showModal();
  });
  await opener.click();
  const dialogs = page.locator("dialog:modal");
  await expect(dialogs).toHaveCount(2);
  await expect(page.getByRole("heading")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialogs).toHaveCount(2);
  await complete(opener);
  await expect(dialogs).toHaveCount(1);
  await expect(opener).toBeFocused();
  await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
  await opener.click();
  await expect(dialogs).toHaveCount(2);
  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    dialog.append(document.createElement("button"));
    document.body.append(dialog);
    dialog.showModal();
  });
  const newest = page.locator("body > dialog:last-child button");
  await expect(newest).toBeFocused();
  await complete(opener);
  await expect(dialogs).toHaveCount(2);
  await expect(newest).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(dialogs).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialogs).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
});
