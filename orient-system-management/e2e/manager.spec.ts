import { expect, test, type Page, type Route } from "@playwright/test";

const apiBaseUrl = "https://api.example.test";
const sessionUrl = apiBaseUrl + "/api/v1/admin/session";

async function mockSession(
  page: Page,
  respond: (route: Route) => Promise<void>,
) {
  await page.route("**/config.json", (route) =>
    route.fulfill({ json: { apiBaseUrl } }),
  );
  await page.route(sessionUrl, async (route) => {
    expect(route.request().method()).toBe("GET");
    await respond(route);
  });
}

function reply(route: Route, status: number, json: unknown) {
  return route.fulfill({
    status,
    json,
    headers: {
      "Access-Control-Allow-Origin": new URL(route.request().frame().url())
        .origin,
      "Access-Control-Allow-Credentials": "true",
      "Cache-Control": "no-store",
    },
  });
}

function verified(route: Route) {
  return reply(route, 200, {
    data: {
      user: {
        id: "8ee7d05f-74ca-4c67-9b14-b758686bbc2d",
        name: "Example",
        email: "user@example.com",
        role: "admin",
        isActive: true,
        lastLoginAt: null,
        createdAt: "2025-01-01T00:00:00Z",
        updatedAt: "2025-01-01T00:00:00Z",
      },
      expiresAt: new Date(Date.now() + 3600000).toISOString(),
    },
  });
}

test("loads the built public Manager and its stylesheet without a backend", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/config.json", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto("/login");
  await expect(page).toHaveTitle("Orient System Manager");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: "Orient System Manager", level: 1 }),
  ).toBeVisible();
  await expect(main).toHaveCSS("display", "grid");
  await expect(main.locator("form,input")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("blocks missing, malformed and unsafe settings until setup is corrected", async ({
  page,
}) => {
  let attempts = 0;
  const requests: string[] = [];
  await page.route("**/api/**", (route) => {
    requests.push(route.request().url());
    return verified(route);
  });
  await page.route("**/config.json", (route) => {
    switch (++attempts) {
      case 1:
        return route.fulfill({ status: 404 });
      case 2:
        return route.fulfill({ body: "<html>invalid</html>" });
      case 3:
        return route.fulfill({
          json: { apiBaseUrl: "http://api.example.test" },
        });
      default:
        return route.fulfill({ json: { apiBaseUrl } });
    }
  });
  await page.goto("/");
  await expect(page).toHaveURL("/dashboard");
  for (let index = 1; index <= 3; index++) {
    await expect(page.getByRole("alert")).toContainText("/config.json");
    await expect(page.getByRole("navigation")).toHaveCount(0);
    expect(requests).toEqual([]);
    expect(attempts).toBe(index);
    await page.getByRole("button", { name: "Try again" }).click();
    await expect.poll(() => attempts).toBe(index + 1);
  }
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();
  expect(requests).toEqual([sessionUrl]);
});

test("shows pending and retry states, then replaces the protected URL on confirmed expiry", async ({
  page,
}) => {
  let release: () => void = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  let lookups = 0;
  await mockSession(page, async (route) => {
    const first = ++lookups === 1;
    if (first) await hold;
    await reply(route, first ? 503 : 401, {
      error: {
        code: first ? "SERVICE_UNAVAILABLE" : "SESSION_EXPIRED",
        message: "private details",
        requestId: "33af96ee-49b1-42d4-88d7-f07e5e42465c",
      },
    });
  });
  await page.goto("/missing");
  await page.getByRole("link", { name: "Go to dashboard" }).click();
  await expect(page.getByRole("status")).toHaveText("Checking your session…");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  release();
  await expect(page.getByRole("alert")).toContainText("verify your session");
  await expect(page.getByText("private details")).toHaveCount(0);
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("status")).toHaveText(
    "Your session has expired.",
  );
  await page.goBack();
  await expect(page).toHaveURL("/missing");
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  expect(lookups).toBe(2);
});

test("uses browser history, preserves the document on internal links and rechecks on refresh", async ({
  page,
}) => {
  let documents = 0;
  let lookups = 0;
  page.on("request", (request) => {
    if (request.isNavigationRequest()) documents++;
  });
  await mockSession(page, (route) => {
    lookups++;
    return verified(route);
  });
  await page.goto("/unknown/nested");
  const link = page.getByRole("link", { name: "Go to dashboard" });
  await expect(link).toHaveAttribute("href", "/dashboard");
  await link.click();
  const dashboard = page.getByRole("heading", { name: "Dashboard", level: 1 });
  await expect(dashboard).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Page not found" }),
  ).toBeVisible();
  await page.goForward();
  await expect(dashboard).toBeVisible();
  expect(documents).toBe(1);
  expect(lookups).toBe(2);
  await page.reload();
  await expect(dashboard).toBeVisible();
  expect(documents).toBe(2);
  expect(lookups).toBe(3);
});

for (const theme of ["light", "dark"] as const) {
  test(
    "keeps sidebar and narrow navigation keyboard accessible in " + theme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await mockSession(page, verified);
      await page.goto("/dashboard#start");
      const nav = page.getByRole("navigation", { name: "Main navigation" });
      const link = nav.getByRole("link", { name: "Dashboard" });
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(link).toHaveAttribute("href", "/dashboard");
      await expect(link).toHaveCSS("width", "212px");
      await page.keyboard.press("Tab");
      const toggle = page.getByRole("button", { name: "Collapse sidebar" });
      await expect(toggle).toBeFocused();
      await page.keyboard.press("Space");
      await expect(link).toHaveCSS("width", "44px");
      await expect(link).toHaveAttribute("aria-label", "Dashboard");
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS("outline-style", "solid");
      // Observe whether the router consumed a modified click, without opening a tab.
      const intercepted = await link.evaluate((anchor) => {
        let prevented = false;
        document.addEventListener(
          "click",
          (event) => {
            prevented = event.defaultPrevented;
            event.preventDefault();
          },
          { once: true },
        );
        anchor.dispatchEvent(
          new MouseEvent("click", {
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
        return prevented;
      });
      expect(intercepted).toBe(false);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL("/dashboard");
      await expect(link).toBeFocused();
      await expect(
        page.getByRole("button", { name: "Expand sidebar" }),
      ).toBeVisible();
      await page.setViewportSize({ width: 320, height: 640 });
      await expect(nav).toHaveCount(0);
      const menu = page.getByRole("button", { name: "Open navigation" });
      await menu.focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      await expect(link).toHaveText("Dashboard");
      await expect(link).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await menu.click();
      await link.click();
      await expect(menu).toBeFocused();
      await expect(nav).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
    },
  );
}
