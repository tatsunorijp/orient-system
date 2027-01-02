import { expect, test } from "@playwright/test";
import { story, color, contrast } from "./storybook";

for (const theme of ["light", "dark"]) {
  test(
    "warning roles and off Switch contrast in " + theme,
    async ({ page }) => {
      await story(page, "controls-inputs--selection", theme);
      const medium = page.getByRole("switch", { name: "Available" });
      const small = page.getByRole("switch", { name: "Visible" });
      await expect(medium).toBeVisible();
      const warning = await page.evaluate(() => {
        const probe = document.createElement("span");
        document.body.append(probe);
        function resolve(role: string) {
          probe.style.color = "var(--" + role + ")";
          return getComputedStyle(probe).color;
        }
        const colors = {
          text: resolve("warning-text"),
          icon: resolve("warning-icon"),
          alias: resolve("warning"),
          fill: resolve("warning-background"),
          onFill: resolve("on-warning"),
          surface: resolve("surface"),
          background: getComputedStyle(document.body).backgroundColor,
        };
        probe.remove();
        return colors;
      });
      const light = theme === "light";
      expect(warning.text).toBe(
        light ? "rgb(148, 98, 0)" : "rgb(255, 210, 103)",
      );
      expect(warning.icon).toBe(warning.text);
      expect(warning.alias).toBe(warning.text);
      expect(contrast(warning.text, warning.background)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(contrast(warning.text, warning.surface)).toBeGreaterThanOrEqual(
        4.5,
      );
      expect(warning.fill).toBe(
        light ? "rgb(243, 188, 53)" : "rgb(255, 210, 103)",
      );
      expect(warning.onFill).toBe("rgb(16, 53, 54)");
      expect(contrast(warning.onFill, warning.fill)).toBeGreaterThan(7);

      await medium.press("Space");
      for (const [control, surface] of [
        [medium, "surface"],
        [small, "surface-muted"],
      ] as const) {
        await expect(control).not.toBeChecked();
        const adjacent = await page.evaluate((role) => {
          document.body.style.backgroundColor = "var(--" + role + ")";
          return getComputedStyle(document.body).backgroundColor;
        }, surface);
        const track = await color(control, "background-color");
        const thumb = await color(control, "background-color", "::before");
        expect(track).toBe("rgb(112, 132, 132)");
        expect(thumb).toBe("rgb(255, 255, 255)");
        expect(contrast(thumb, track)).toBeGreaterThanOrEqual(3);
        expect(contrast(track, adjacent)).toBeGreaterThanOrEqual(3);
        await expect(control).toBeFocused();
        await expect(control).toHaveCSS("outline-width", "2px");
        expect(
          contrast(await color(control, "outline-color"), adjacent),
        ).toBeGreaterThanOrEqual(3);
        await control.press("Space");
        await expect(control).toBeChecked();
        await expect(control).toHaveCSS("background-color", "rgb(0, 123, 126)");
        await page.keyboard.press("Tab");
      }
    },
  );

  test("password controls fit narrow fields in " + theme, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 });
    await story(page, "controls-inputs--fields", theme);
    await expect(
      page.getByLabel("Visible example", { exact: true }),
    ).toHaveAttribute("type", "text");
    const focused = page.getByLabel("Focused password", { exact: true });
    await expect(focused).toBeFocused();
    await expect(focused).toHaveCSS("outline-width", "2px");
    const input = page.getByLabel("Store password", { exact: true });
    await expect(input).toHaveCSS("height", "44px");
    await expect(input).toHaveCSS("border-radius", "10px");
    await expect(input).toHaveAccessibleDescription(
      "Choose a different password.",
    );
    const toggle = page.getByRole("button", { name: "Show store password" });
    await expect(toggle).toHaveCSS("width", "40px");
    await expect(toggle).toHaveCSS("height", "44px");
    await expect(toggle.locator("svg")).toHaveCSS("width", "18px");
    await expect(toggle).toHaveCSS(
      "color",
      theme === "light" ? "rgb(69, 98, 99)" : "rgb(189, 208, 202)",
    );
    const longValue = "x".repeat(80);
    await input.fill(longValue);
    await toggle.click();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(longValue);
    await expect(input).toHaveAttribute("type", "text");
    const spacing = await input.evaluate((node) => {
      const [leading, error, eye] = Array.from(
        node.parentElement?.querySelectorAll("svg") ?? [],
        (svg) => svg.getBoundingClientRect(),
      );
      if (!leading || !error || !eye) throw new Error("Missing field icons");
      const rect = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return {
        start: rect.left + parseFloat(style.paddingLeft) - leading.right,
        end: error.left - (rect.right - parseFloat(style.paddingRight)),
        gap: eye.left - error.right,
      };
    });
    expect(spacing.start).toBeGreaterThan(0);
    expect(spacing.end).toBeGreaterThan(0);
    expect(spacing.gap).toBeGreaterThanOrEqual(8);
    await expect(
      page.getByRole("button", { name: "Show disabled password" }),
    ).toBeDisabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
  });

  test(
    "password keyboard and native form behavior in " + theme,
    async ({ page }) => {
      await story(page, "controls-inputs--fields", theme);
      await expect(
        page.getByLabel("Focused password", { exact: true }),
      ).toBeFocused();
      const input = page.getByLabel("Password", { exact: true });
      const field = page.locator('[data-ui="field"]').filter({ has: input });
      await field.evaluate((node) => {
        const form = document.createElement("form");
        form.addEventListener("submit", (event) => {
          event.preventDefault();
          form.dataset.submitted = "true";
        });
        node.before(form);
        form.append(node);
      });
      const form = page.locator("form").filter({ has: input });
      await input.fill("example");
      const toggle = page.getByRole("button", {
        name: "Show password",
        exact: true,
      });
      await toggle.click();
      await expect(input).toBeFocused();
      await page.keyboard.press("Tab");
      const hide = page.getByRole("button", {
        name: "Hide password",
        exact: true,
      });
      await expect(hide).toBeFocused();
      await expect(hide).toHaveCSS("outline-width", "2px");
      expect(
        contrast(
          await color(hide, "outline-color"),
          await color(input, "background-color"),
        ),
      ).toBeGreaterThanOrEqual(3);
      await page.keyboard.press("Space");
      await expect(toggle).toBeFocused();
      await expect(input).toHaveAttribute("type", "password");
      await page.keyboard.press("Enter");
      await expect(input).toHaveAttribute("type", "text");
      await expect(form).not.toHaveAttribute("data-submitted");
      await page.keyboard.press("Shift+Tab");
      await expect(input).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(form).toHaveAttribute("data-submitted", "true");
    },
  );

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

for (const theme of ["light", "dark"]) {
  test(
    "uses the bound Avatar sizes, typography and contrast in " + theme,
    async ({ page }) => {
      await story(page, "avatar--sizes", theme);
      for (const [size, diameter, padding, font] of [
        ["small", 32, 4, 12],
        ["medium", 40, 6, 14],
        ["large", 64, 12, 18],
      ] as const) {
        const avatar = page.locator(
          '[data-ui="avatar"][data-size="' + size + '"]',
        );
        await expect(avatar).toHaveText("AR");
        await expect(avatar).toHaveCSS("width", diameter + "px");
        await expect(avatar).toHaveCSS("height", diameter + "px");
        await expect(avatar).toHaveCSS("padding", padding + "px");
        await expect(avatar).toHaveCSS("border-radius", "999px");
        await expect(avatar).toHaveCSS("font-size", font + "px");
        await expect(avatar).toHaveCSS("font-weight", "600");
        const fill = await color(avatar, "background-color");
        expect(fill).toBe(
          theme === "light" ? "rgb(229, 242, 242)" : "rgb(32, 68, 62)",
        );
        expect(contrast(await color(avatar), fill)).toBeGreaterThan(4.5);
      }
      await story(page, "controls-actions--sizes", theme);
      const action = page.getByRole("button", { name: "Remove item" }).nth(1);
      await expect(action).toHaveCSS("height", "44px");
      await expect(action).toHaveCSS(
        "color",
        theme === "light" ? "rgb(152, 41, 67)" : "rgb(255, 147, 167)",
      );
      await expect(action).toHaveCSS("border-color", await color(action));
    },
  );
}

for (const theme of ["light", "dark"]) {
  test("image states share stable geometry in " + theme, async ({ page }) => {
    await page.setViewportSize({
      width: theme === "light" ? 1280 : 320,
      height: 700,
    });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await story(page, "image--states", theme);
    const tiles = page.locator('[data-ui="image"]');
    await expect(tiles).toHaveCount(4);
    for (const tile of await tiles.all()) {
      await expect(tile).toHaveCSS("width", "40px");
      await expect(tile).toHaveCSS("height", "40px");
      await expect(tile).toHaveCSS("border-radius", "8px");
      await expect(tile).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(241, 243, 241)" : "rgb(38, 50, 48)",
      );
    }
    const photo = page.getByRole("img", { name: "Sun over the hills" });
    await expect(photo).toHaveCSS("object-fit", "cover");
    await expect(photo).toHaveJSProperty("naturalWidth", 120);
    await expect(tiles.last().locator("svg")).toHaveCSS("width", "20px");
    const spinner = tiles.first().locator("svg");
    await expect(spinner).toHaveCSS("animation-name", "spin");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(spinner).toHaveCSS("animation-name", "none");
  });
}
