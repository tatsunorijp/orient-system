import type { Page } from "@playwright/test";

export const fixtureURL = "http://127.0.0.1:4175/e2e/fixtures.html";

// Model a caller update without moving user focus or interacting through an inert layer.
export async function updateCaller(page: Page, name: string) {
  await page
    .getByRole("button", { name, exact: true, includeHidden: true })
    .evaluate((button: HTMLButtonElement) => button.click());
}
