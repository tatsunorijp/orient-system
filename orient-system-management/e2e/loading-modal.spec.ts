import { expect, test, type Locator, type Page } from "@playwright/test";
import { fixtureURL, updateCaller } from "./caller";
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
      expect(await dialog.boundingBox()).toMatchObject({ x: 16, width: 288 });
      await page.setViewportSize({ width: 320, height: 200 });
      await dialog.getByRole("heading").evaluate((node) => {
        node.textContent += "Processing".repeat(12);
      });
      await dialog.locator("p").evaluate((node) => {
        node.textContent = "A longer description with details. ".repeat(12);
      });
      await expect(dialog).toBeInViewport({ ratio: 1 });
      await expect(dialog).toHaveCSS("height", "168px");
      await expect(dialog).toHaveCSS("overflow-y", "auto");
      expect(
        await dialog.evaluate(
          (node) =>
            node.scrollWidth <= node.clientWidth &&
            node.scrollHeight > node.clientHeight,
        ),
      ).toBe(true);
      await expect(ring).toBeInViewport({ ratio: 1 });
      await dialog.getByRole("heading").press("End");
      await expect
        .poll(() =>
          dialog.evaluate((node) => {
            const text = node.querySelector("p");
            return (
              node.scrollTop > 0 &&
              text &&
              text.getBoundingClientRect().bottom <=
                node.getBoundingClientRect().bottom
            );
          }),
        )
        .toBe(true);
      await expect(ring).not.toBeInViewport();
      await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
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

async function expectUnlocked(page: Page) {
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator(":modal")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
}

for (const kind of ["editor", "alert"]) {
  test(
    "Strict Mode loading blocks and restores the React " + kind,
    async ({ page }) => {
      await page.goto(
        kind === "editor" ? fixtureURL + "?controlled" : fixtureURL,
      );
      const opener = page.getByRole("button", { name: "Open " + kind });
      const dialogs = page.locator("dialog:modal");
      const save = page.getByRole("button", { name: "Save" });
      const close = page.getByRole("button", { name: "Close", exact: true });
      for (const dismissal of ["Escape", "Close"]) {
        await opener.click();
        await expect(close).toBeFocused();
        const box = await close.boundingBox();
        if (!box) throw new Error("Missing close button");
        await save.press("Enter");
        const loading = page.getByRole("dialog", { name: "Working" });
        await expect(dialogs).toHaveCount(2);
        await expect(loading.getByRole("heading")).toBeFocused();
        // The underlying Close button is outside the narrower loading card.
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.click(4, 4);
        await page.keyboard.press("Escape");
        for (const key of ["Tab", "Shift+Tab", "Enter", "Space"]) {
          await page.keyboard.press(key);
          await expect(
            page.locator('dialog[data-ui="modal"] :focus'),
          ).toHaveCount(0);
        }
        await expect(loading).toBeVisible();
        await expect(dialogs).toHaveCount(2);
        await updateCaller(page, "Finish");
        await expect(save).toBeFocused();
        await expect(dialogs).toHaveCount(1);
        await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
        if (dismissal === "Escape") await page.keyboard.press("Escape");
        else await close.click();
        await expect(opener).toBeFocused();
        await expectUnlocked(page);
      }
    },
  );
}

test("closing both React dialogs returns focus to the editor opener", async ({
  page,
}) => {
  await page.goto(fixtureURL + "?controlled");
  const opener = page.getByRole("button", { name: "Open editor" });
  await opener.click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("dialog:modal")).toHaveCount(2);
  await updateCaller(page, "Finish both");
  await expectUnlocked(page);
  await expect(opener).toBeFocused();
});

for (const change of ["Remove", "Disable"]) {
  test(
    change + " the loading opener and keep focus inside the editor",
    async ({ page }) => {
      await page.goto(fixtureURL);
      await page.getByRole("button", { name: "Open editor" }).click();
      await page.getByRole("button", { name: "Save" }).click();
      await expect(
        page.getByRole("heading", { name: "Working" }),
      ).toBeFocused();
      await updateCaller(page, change + " action");
      await updateCaller(page, "Finish");
      await expect(page.getByRole("dialog", { name: "Editor" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expectUnlocked(page);
    },
  );
}

test("a newer React dialog retains focus and unmount releases the top layer", async ({
  page,
}) => {
  await page.goto(fixtureURL);
  await page.getByRole("button", { name: "Open editor" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await updateCaller(page, "Open newer");
  const newest = page.getByRole("button", { name: "Close newer" });
  await expect(page.locator("dialog:modal")).toHaveCount(3);
  await expect(newest).toBeFocused();
  await updateCaller(page, "Finish");
  await expect(page.locator("dialog:modal")).toHaveCount(2);
  await expect(newest).toBeFocused();
  await newest.click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("dialog:modal")).toHaveCount(2);
  await updateCaller(page, "Unmount");
  await expectUnlocked(page);
});
