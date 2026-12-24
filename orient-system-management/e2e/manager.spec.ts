import { expect, test } from "@playwright/test";

test("loads the built Manager and its stylesheet", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveTitle("Orient System Manager");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: "Orient System Manager", level: 1 }),
  ).toBeVisible();
  await expect(main).toHaveCSS("display", "grid");
});
