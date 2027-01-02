import { expect, test, type Page, type Route } from "@playwright/test";
import { managerCsp } from "./manager-csp";
import { apiBaseUrl, sessionUrl, reply, sessionDocument } from "./api";

const categoryListUrl =
  apiBaseUrl + "/api/v1/admin/categories?offset=0&limit=25";
const productListUrl = apiBaseUrl + "/api/v1/admin/products?offset=0&limit=25";
const optionsUrl = apiBaseUrl + "/api/v1/admin/categories?offset=0&limit=50";
async function emptyCatalog(page: Page) {
  await page.route(apiBaseUrl + "/api/v1/admin/menu", (route) =>
    reply(route, 200, {
      data: { orderVersion: 1, categories: [], products: [] },
    }),
  );

  for (const [url, limit] of [
    [productListUrl, 25],
    [optionsUrl, 50],
  ] as const)
    await page.route(url, (route) =>
      reply(route, 200, {
        data: [],
        pagination: { offset: 0, limit, total: 0 },
      }),
    );
  await page.route(categoryListUrl, (route) =>
    reply(route, 200, {
      data: [],
      pagination: { offset: 0, limit: 25, total: 0 },
    }),
  );
}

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

function verified(route: Route) {
  return reply(route, 200, sessionDocument());
}

test("loads the built not-found page and stylesheet without a backend", async ({
  page,
}) => {
  const requests: string[] = [];
  await page.route("**/config.json", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto("/missing");
  await expect(page).toHaveTitle("Orient System Manager");
  const main = page.getByRole("main");
  await expect(
    main.getByRole("heading", { name: "Página no encontrada", level: 1 }),
  ).toBeVisible();
  await expect(main).toHaveCSS("display", "grid");
  await expect(main.locator("form,input")).toHaveCount(0);
  expect(requests).toEqual([]);
});

test("loads Access-protected configuration with the Manager cookie before checking the session", async ({
  page,
  baseURL,
}) => {
  const manager = new URL("/", baseURL).href;
  const requests: string[] = [];
  await page.route(manager + "**", async (route) => {
    const request = route.request();
    const cookies = await request.headerValue("cookie");
    if (!cookies?.split("; ").includes("CF_Authorization=example"))
      return route.fulfill({ status: 403 });
    if (request.url() === manager + "config.json") {
      requests.push("config");
      return route.fulfill({ json: { apiBaseUrl } });
    }
    return route.continue();
  });
  await page.route(sessionUrl, (route) => {
    requests.push("session");
    return verified(route);
  });
  await emptyCatalog(page);

  expect((await page.goto("/config.json"))?.status()).toBe(403);
  await page.context().addCookies([
    {
      url: manager,
      name: "CF_Authorization",
      value: "example",
      httpOnly: true,
    },
  ]);
  await page.goto("/products");
  await expect(page.getByRole("link", { name: "Productos" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(requests).toEqual(["config", "session"]);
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
    await page.getByRole("button", { name: "Reintentar" }).click();
    await expect.poll(() => attempts).toBe(index + 1);
  }
  await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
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
  await page.getByRole("link", { name: "Ir al inicio" }).click();
  await expect(page.getByRole("status")).toHaveText("Verificando tu sesión…");
  await expect(page.getByRole("navigation")).toHaveCount(0);
  release();
  await expect(page.getByRole("alert")).toContainText("verificar tu sesión");
  await expect(page.getByText("private details")).toHaveCount(0);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page).toHaveURL("/login");
  await expect(page.getByRole("status")).toHaveText(
    "Tu sesión venció. Volvé a iniciar sesión.",
  );
  await page.goBack();
  await expect(page).toHaveURL("/missing");
  await expect(
    page.getByRole("heading", { name: "Página no encontrada" }),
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
  const link = page.getByRole("link", { name: "Ir al inicio" });
  await expect(link).toHaveAttribute("href", "/dashboard");
  await link.click();
  const dashboard = page.getByRole("heading", { name: "Inicio", level: 1 });
  await expect(dashboard).toBeVisible();
  await page.goBack();
  await expect(
    page.getByRole("heading", { name: "Página no encontrada" }),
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
      await emptyCatalog(page);
      await page.goto("/dashboard#start");
      const nav = page.getByRole("navigation", {
        name: "Navegación principal",
      });
      const link = nav.getByRole("link", { name: "Inicio" });
      const products = nav.getByRole("link", { name: "Productos" });
      await expect(products).toHaveAttribute("href", "/products");
      await expect(products).toHaveCSS("width", "216px");
      await expect(products.locator("svg.lucide-package")).toHaveAttribute(
        "width",
        "20",
      );
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(link).toHaveAttribute("href", "/dashboard");
      await expect(link).toHaveCSS("width", "216px");
      await page.keyboard.press("Tab");
      const toggle = page.getByRole("button", { name: "Contraer menú" });
      await expect(toggle).toBeFocused();
      await page.keyboard.press("Space");
      await expect(link).toHaveCSS("width", "44px");
      await expect(link).toHaveAttribute("aria-label", "Inicio");
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      await expect(link).toHaveCSS("outline-style", "solid");
      // Observe whether the router consumed a modified click, without opening a tab.
      for (const item of [link, products]) {
        const intercepted = await item.evaluate((anchor) => {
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
      }
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL("/dashboard");
      await expect(link).toBeFocused();
      await expect(
        page.getByRole("button", { name: "Expandir menú" }),
      ).toBeVisible();
      const profile = nav.getByRole("link", { name: "Mi cuenta" });
      await page.keyboard.press("Tab");
      await expect(products).toBeFocused();
      await expect(products).toHaveCSS("width", "44px");
      await expect(products).toHaveAttribute("aria-label", "Productos");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL("/products");
      await expect(products).toHaveAttribute("aria-current", "page");
      await expect(products).toBeFocused();
      await expect(link).not.toHaveAttribute("aria-current", "page");
      await expect(
        page.getByRole("button", { name: "Expandir menú" }),
      ).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(profile).toBeFocused();
      await expect(profile).toHaveCSS("outline-style", "solid");
      await expect(profile).toHaveAttribute("href", "/account");
      await expect(profile).toHaveText("E");
      await page.keyboard.press("Enter");
      await expect(profile).toHaveAttribute("aria-current", "page");
      await expect(
        page.getByRole("heading", { name: "Mi cuenta" }),
      ).toBeVisible();
      await link.click();
      await page.setViewportSize({ width: 320, height: 640 });
      await expect(nav).toHaveCount(0);
      const menu = page.getByRole("button", { name: "Abrir menú" });
      await menu.focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Tab");
      await expect(link).toBeFocused();
      await expect(link).toHaveText("Inicio");
      await expect(link).toHaveAttribute("aria-current", "page");
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await menu.click();
      await link.click();
      await expect(menu).toBeFocused();
      await expect(nav).toHaveCount(0);
      await menu.click();
      await products.click();
      await expect(page).toHaveURL("/products");
      await expect(nav).toHaveCount(0);
      await expect(menu).toBeFocused();
      await menu.click();
      await expect(products).toHaveAttribute("aria-current", "page");
      await profile.click();
      await expect(page).toHaveURL("/account");
      await expect(menu).toBeFocused();
      await expect(nav).toHaveCount(0);
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
    },
  );
}

for (const theme of ["light", "dark"] as const) {
  test(
    "opens Menu with all Catalog tabs enabled in " + theme,
    async ({ page }) => {
      const requests: string[] = [];
      page.on("request", (request) => {
        if (request.url().includes("/api/")) requests.push(request.url());
      });
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 1440, height: 900 });
      await mockSession(page, verified);
      await emptyCatalog(page);
      await page.goto("/products");
      const heading = page.getByRole("heading", {
        level: 1,
        name: "Productos",
      });
      await expect(heading).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const link = page.getByRole("link", { name: "Productos" });
      await expect(link).toHaveAttribute("aria-current", "page");
      await expect(link).toHaveCSS(
        "background-color",
        theme === "light" ? "rgb(229, 242, 242)" : "rgb(32, 68, 62)",
      );
      await expect(heading).toHaveCSS("font-size", "28px");
      await expect(heading).toHaveCSS("line-height", "36px");
      const list = page.getByRole("tablist", {
        name: "Secciones de productos",
      });
      const tabs = list.getByRole("tab");
      await expect(tabs).toHaveText([
        "Menú",
        "Todos los productos",
        "Categorías",
      ]);
      expect(await list.boundingBox()).toMatchObject({
        x: 297,
        y: 84,
        height: 44,
      });
      for (const [index, width] of [116, 184, 132].entries())
        await expect(tabs.nth(index)).toHaveCSS("width", width + "px");
      const selected = list.getByRole("tab", {
        name: "Menú",
        selected: true,
      });
      await expect(selected).toBeEnabled();
      await expect(selected).toHaveCSS(
        "border-bottom-color",
        theme === "light" ? "rgb(0, 123, 126)" : "rgb(97, 214, 209)",
      );
      await expect(selected).toHaveCSS("font-weight", "600");
      const panel = page.getByRole("tabpanel", { name: "Menú" });
      await expect(panel.getByRole("status")).toHaveText(
        "Todavía no hay productos ni categorías en el menú.",
      );
      expect(await selected.getAttribute("aria-controls")).toBe(
        await panel.getAttribute("id"),
      );
      for (const tab of await tabs.all()) await expect(tab).toBeEnabled();
      await page.getByRole("link", { name: "Inicio" }).click();
      const home = page.getByRole("heading", { name: "Inicio" });
      await expect(home).toBeVisible();
      await page.goBack();
      await expect(heading).toBeVisible();
      await expect(panel.getByRole("searchbox")).toBeVisible();
      await page.goForward();
      await expect(page).toHaveURL("/dashboard");
      await expect(home).toBeVisible();
      await link.click();
      await expect(heading).toBeVisible();
      await page.setViewportSize({ width: 320, height: 640 });
      const menu = page.getByRole("button", { name: "Abrir menú" });
      await menu.focus();
      await page.keyboard.press("Tab");
      await expect(selected).toBeFocused();
      await expect(selected).toHaveCSS("outline-style", "solid");
      for (const [key, index] of [
        ["ArrowLeft", 2],
        ["ArrowRight", 0],
        ["ArrowRight", 1],
        ["End", 2],
        ["Home", 0],
        ["Enter", 0],
        ["Space", 0],
      ] as const) {
        await page.keyboard.press(key);
        await expect(tabs.nth(index)).toHaveAttribute("aria-selected", "true");
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await expect(tabs.nth(index)).toBeFocused();
      }
      await page.keyboard.press("Tab");
      await expect(panel).toBeFocused();
      await expect(panel.getByRole("status")).toBeVisible();
      for (const tab of await tabs.all()) {
        await expect(tab).toBeInViewport({ ratio: 1 });
        expect(
          await tab.evaluate(
            (el) =>
              el.scrollWidth <= el.clientWidth &&
              el.scrollHeight <= el.clientHeight,
          ),
        ).toBe(true);
      }
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(320);
      expect(requests.filter((url) => url === sessionUrl)).toHaveLength(1);
      expect(requests.filter((url) => url === categoryListUrl)).toHaveLength(2);
      expect(requests.filter((url) => url === productListUrl)).toHaveLength(1);
      expect(requests.filter((url) => url === optionsUrl)).toHaveLength(1);
      expect(
        requests.filter((url) => url.endsWith("/admin/menu")),
      ).toHaveLength(5);
      expect(requests).toHaveLength(10);
    },
  );

  test(
    "signs in with the keyboard, switches themes, restores and signs out in " +
      theme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await page.setViewportSize({ width: 1440, height: 900 });
      const policy = managerCsp();
      const violations: string[] = [];
      page.on("console", (message) => {
        if (/content security policy/i.test(message.text()))
          violations.push(message.text());
      });
      await page.route(/\/(dashboard|account)$/, async (route) => {
        const response = await route.fetch();
        await route.fulfill({
          response,
          headers: { ...response.headers(), "Content-Security-Policy": policy },
        });
      });
      let authenticated = false;
      let lookups = 0;
      let submissions = 0;
      let revocations = 0;
      await mockSession(page, (route) => {
        lookups++;
        return authenticated
          ? verified(route)
          : reply(route, 401, {
              error: {
                code: "UNAUTHENTICATED",
                requestId: "33af96ee-49b1-42d4-88d7-f07e5e42465c",
                message: "Missing session",
              },
            });
      });
      await page.route(apiBaseUrl + "/api/auth/sign-in/email", (route) => {
        expect(route.request().method()).toBe("POST");
        expect(route.request().postDataJSON()).toEqual({
          email: "user@example.com",
          password: " a ",
        });
        submissions++;
        authenticated = true;
        return reply(route, 200, { redirect: false, ...sessionDocument() });
      });
      await page.route(apiBaseUrl + "/api/auth/sign-out", (route) => {
        expect(route.request().method()).toBe("POST");
        expect(route.request().postData()).toBeNull();
        revocations++;
        authenticated = false;
        return reply(route, 200, { success: true });
      });
      await page.goto("/dashboard");
      const email = page.getByLabel("Correo electrónico");
      const password = page.getByLabel("Contraseña", { exact: true });
      await expect(email).toBeVisible();
      await expect(page.locator("form")).toHaveCSS("width", "384px");
      await expect(
        page.getByRole("button", { name: "Iniciar sesión" }),
      ).toHaveCSS("height", "52px");
      await expect(page.getByText(/Recuperar|Registrar/)).toHaveCount(0);
      await page.keyboard.press("Tab");
      await expect(email).toBeFocused();
      await email.fill("user@example.com");
      await page.keyboard.press("Tab");
      await expect(password).toBeFocused();
      await password.fill(" a ");
      await page.keyboard.press("Tab");
      await expect(
        page.getByRole("button", { name: "Mostrar contraseña" }),
      ).toBeFocused();
      await page.keyboard.press("Space");
      await expect(password).toHaveAttribute("type", "text");
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await expect(page.getByRole("heading", { name: "Inicio" })).toBeVisible();
      expect(submissions).toBe(1);
      expect(lookups).toBe(1);
      const profile = page.getByRole("link", { name: "Mi cuenta" });
      await expect(profile).toContainText("Example");
      await expect(profile).toContainText("Administrador");
      await profile.focus();
      await page.keyboard.press("Enter");
      await expect(profile).toHaveAttribute("aria-current", "page");
      const cards = page.locator('[data-ui="card"]');
      await expect(cards).toHaveCount(3);
      await expect(page.locator("aside")).toHaveCSS("width", "249px");
      expect(await cards.first().boundingBox()).toMatchObject({
        x: 297,
        y: 88,
      });
      expect(await profile.boundingBox()).toMatchObject({
        x: 16,
        y: 836,
        width: 216,
        height: 40,
      });
      for (const [index, height] of [331, 122, 152].entries()) {
        await expect(cards.nth(index)).toHaveCSS("height", height + "px");
        await expect(cards.nth(index)).toHaveCSS("width", "760px");
      }
      expect(lookups).toBe(1);
      await page.keyboard.press("Tab");
      const toggle = page.getByRole("switch", { name: "Modo oscuro" });
      await expect(toggle).toBeFocused();
      await expect(toggle).toBeChecked({ checked: theme === "dark" });
      await page.keyboard.press("Space");
      const preference = theme === "light" ? "dark" : "light";
      await expect(page.locator("html")).toHaveCSS("color-scheme", preference);
      await page.reload();
      await expect(toggle).toBeChecked({ checked: preference === "dark" });
      expect(lookups).toBe(2);
      await toggle.focus();
      await page.keyboard.press("Tab");
      const logout = page.getByRole("button", { name: "Cerrar sesión" });
      await expect(logout).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(email).toBeVisible();
      await expect(page).toHaveURL("/login");
      expect(revocations).toBe(1);
      await expect(page.locator("html")).toHaveAttribute(
        "data-theme",
        preference,
      );
      expect(
        await page.evaluate(() => ({ ...localStorage, ...sessionStorage })),
      ).toEqual({ "manager.theme": preference });
      await page.goBack();
      await expect(page).toHaveURL("/login");
      await expect(email).toBeVisible();
      await expect(page.getByRole("navigation")).toHaveCount(0);
      await expect(page.getByText("user@example.com")).toHaveCount(0);
      expect(lookups).toBe(3);
      expect(violations).toEqual([]);
    },
  );

  test(
    "keeps login and long account details readable at narrow widths in " +
      theme,
    async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      const doc = sessionDocument();
      doc.data.user.name = "Á".repeat(120);
      doc.data.user.email = "a".repeat(240) + "@example.org";
      let authorized = false;
      await mockSession(page, (route) =>
        authorized
          ? reply(route, 200, doc)
          : reply(route, 401, {
              error: {
                code: "UNAUTHENTICATED",
                requestId: "33af96ee-49b1-42d4-88d7-f07e5e42465c",
                message: "Denied",
              },
            }),
      );
      for (const width of [320, 720, 768, 1024]) {
        await page.setViewportSize({ width, height: 450 });
        authorized = false;
        await page.goto("/login");
        await expect(page.getByLabel("Correo electrónico")).toBeVisible();
        await page.getByRole("button", { name: "Iniciar sesión" }).click();
        await expect(page.getByLabel("Correo electrónico")).toBeFocused();
        await expect(page.getByLabel("Correo electrónico")).toHaveAttribute(
          "aria-invalid",
          "true",
        );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
        authorized = true;
        await page.goto("/account");
        await expect(page.getByText(doc.data.user.email)).toBeVisible();
        if (width < 768)
          await page.getByRole("button", { name: "Abrir menú" }).click();
        await expect(
          page.getByRole("link", { name: "Mi cuenta" }),
        ).toBeVisible();
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBe(width);
      }
    },
  );
}

test.describe("200% desktop zoom equivalent", () => {
  test.use({ viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 });
  test("allows a GET-only check after a lost sign-in response and keeps every control reachable", async ({
    page,
  }) => {
    let authenticated = false;
    let posts = 0;
    await mockSession(page, (route) =>
      authenticated
        ? verified(route)
        : reply(route, 401, {
            error: {
              code: "UNAUTHENTICATED",
              requestId: "33af96ee-49b1-42d4-88d7-f07e5e42465c",
              message: "Denied",
            },
          }),
    );
    await page.route(apiBaseUrl + "/api/auth/sign-in/email", (route) => {
      posts++;
      authenticated = true;
      return route.abort("connectionreset");
    });
    await page.goto("/account");
    await page.getByLabel("Correo electrónico").fill("user@example.com");
    await page.getByLabel("Contraseña", { exact: true }).fill("a");
    await page.getByRole("button", { name: "Iniciar sesión" }).click();
    await expect(page.getByRole("alert")).toContainText("conexión");
    await expect(page.getByRole("navigation")).toHaveCount(0);
    await expect(page.getByLabel("Contraseña", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Verificar sesión" }).press("Enter");
    await expect(page).toHaveURL("/account");
    const logout = page.getByRole("button", { name: "Cerrar sesión" });
    await logout.focus();
    await expect(logout).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(720);
    expect(posts).toBe(1);
  });
});

test("two Manager pages reconcile login and logout through the shared browser channel", async ({
  context,
  page,
}) => {
  const other = await context.newPage();
  let authenticated = false;
  const lookups = new Map<Page, number>();
  for (const tab of [page, other]) {
    await mockSession(tab, (route) => {
      lookups.set(tab, (lookups.get(tab) ?? 0) + 1);
      return authenticated
        ? verified(route)
        : reply(route, 401, {
            error: {
              code: "UNAUTHENTICATED",
              requestId: "33af96ee-49b1-42d4-88d7-f07e5e42465c",
              message: "Denied",
            },
          });
    });
    await tab.goto("/account");
    await expect(tab.getByLabel("Correo electrónico")).toBeVisible();
  }
  await page.route(apiBaseUrl + "/api/auth/sign-in/email", (route) => {
    authenticated = true;
    return reply(route, 200, { redirect: false, ...sessionDocument() });
  });
  await other.route(apiBaseUrl + "/api/auth/sign-out", (route) => {
    authenticated = false;
    return reply(route, 200, { success: true });
  });
  await page.getByLabel("Correo electrónico").fill("user@example.com");
  await page.getByLabel("Contraseña", { exact: true }).fill("fictional");
  await page.getByRole("button", { name: "Iniciar sesión" }).click();
  for (const tab of [page, other]) {
    await expect(tab).toHaveURL("/account");
    await expect(
      tab.getByText("user@example.com", { exact: true }),
    ).toBeVisible();
  }
  expect(lookups.get(page)).toBe(1);
  expect(lookups.get(other)).toBe(2);
  await other.getByRole("button", { name: "Cerrar sesión" }).click();
  for (const tab of [page, other]) {
    await expect(tab).toHaveURL("/login");
    await expect(tab.getByRole("navigation")).toHaveCount(0);
    await expect(tab.getByLabel("Correo electrónico")).toBeVisible();
  }
  expect(lookups.get(page)).toBe(2);
  expect(lookups.get(other)).toBe(2);
});
