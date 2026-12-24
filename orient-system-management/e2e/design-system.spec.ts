import { expect, test, type Page } from "@playwright/test";

async function story(page: Page, id: string, theme = "light") {
  await page.goto(
    "http://127.0.0.1:4174/iframe.html?viewMode=story&id=" +
      id +
      "&globals=theme:" +
      theme,
  );
  await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
}

for (const theme of ["light", "dark"]) {
  test(
    "uses semantic colors and contains modal focus in " + theme,
    async ({ page }) => {
      await page.setViewportSize(
        theme === "light"
          ? { width: 1280, height: 800 }
          : { width: 320, height: 560 },
      );
      await story(page, "feedback--dialogs", theme);
      const trigger = page.getByRole("button", { name: "Open alert" });
      await expect(trigger).toHaveCSS("background-color", "rgb(0, 123, 126)");
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: "Apply changes?" });
      await expect(dialog).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(255, 255, 255)" : "rgb(24, 37, 38)",
      );
      await expect(dialog.getByRole("heading")).toHaveCSS("font-size", "22px");
      const close = dialog.getByRole("button", { name: "Close" });
      await expect(close).toBeFocused();
      await page.keyboard.press("Tab");
      const cancel = dialog.getByRole("button", { name: "Cancel" });
      await expect(cancel).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(
        dialog.getByRole("button", { name: "Confirm" }),
      ).toBeFocused();
      await trigger.evaluate((element) => element.focus());
      await expect(
        dialog.getByRole("button", { name: "Confirm" }),
      ).toBeFocused();
      await page.keyboard.press("Shift+Tab");
      await expect(cancel).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(trigger).toBeFocused();
      for (const name of ["Close", "Cancel", "Confirm"]) {
        await trigger.click();
        await dialog.getByRole("button", { name }).click();
        await expect(trigger).toBeFocused();
        await expect(page.locator("output")).toHaveText(
          name === "Confirm" ? "Confirmed 1" : "Confirmed 0",
        );
      }
      await page.getByText("Open notice").click();
      await page.getByRole("button", { name: "Close" }).click();
      await page.getByText("Open modal").click();
      const long = page.getByRole("dialog");
      expect(
        await long.evaluate(
          (node) =>
            node.scrollHeight > node.clientHeight &&
            node.scrollWidth <= node.clientWidth,
        ),
      ).toBe(true);
      await page.keyboard.press("Escape");
    },
  );
}
test("resolves a Tailwind semantic utility across themes", async ({ page }) => {
  await story(page, "feedback--cards");
  const badge = page.locator(".bg-selection").first();
  await expect(badge).toHaveCSS("background-color", "rgb(229, 242, 242)");
  await page.locator("html").evaluate((root) => (root.dataset.theme = "dark"));
  await expect(badge).toHaveCSS("background-color", "rgb(32, 68, 62)");
});
test("supports keyboard selection, removal, Escape and disabled options", async ({
  page,
}) => {
  await story(page, "controls-inputs--multiple");
  const trigger = page.getByRole("button", { name: "Times", exact: true });
  await trigger.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("checkbox", { name: "Breakfast" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await expect(page.getByRole("checkbox", { name: "Lunch" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Seasonal" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "Remove Lunch" }).first().click();
  await expect(trigger).toHaveAccessibleDescription("Breakfast");
});
test("navigates tabs on a narrow viewport and toggles native controls", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await story(page, "controls-inputs--navigation");
  await page.getByRole("tab", { name: "Details" }).press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Availability" })).toBeFocused();
  await expect(page.getByRole("tabpanel")).toHaveText(
    "Availability information",
  );
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(320);
  await story(page, "controls-inputs--selection");
  const control = page.getByRole("switch", { name: "Available" });
  await control.press("Space");
  await expect(control).not.toBeChecked();
  await expect(page.getByRole("switch", { name: "Locked" })).toBeDisabled();
});

test("changes the action variant and theme from the Storybook toolbar", async ({
  page,
}) => {
  await page.goto(
    "http://127.0.0.1:4174/?path=/story/controls-actions--playground",
  );
  const preview = page.frameLocator("#storybook-preview-iframe");
  await expect(preview.getByText("Save changes")).toBeVisible();
  await page
    .getByRole("combobox", { name: "variant" })
    .selectOption("secondary");
  await expect(preview.getByText("Save changes")).toHaveCSS(
    "color",
    "rgb(0, 92, 95)",
  );
  await page.getByRole("button", { name: /system/i }).click();
  await page.getByText("dark", { exact: true }).click();
  await expect(preview.getByText("Save changes")).toHaveCSS(
    "color",
    "rgb(144, 229, 223)",
  );
});
