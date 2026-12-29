import { expect, test, type Page, type Route } from "@playwright/test";
import { apiBaseUrl, reply, sessionDocument, sessionUrl } from "./api";
import { fixtureURL, updateCaller } from "./caller";

async function start(page: Page) {
  const writes: Route[] = [];
  const now = Date.now();
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 60_000);
  const session = sessionDocument();
  session.data.expiresAt = new Date(now + 2 * 86400000).toISOString();
  await page.route(sessionUrl, (route) => reply(route, 200, session));
  await page.route(apiBaseUrl + "/api/auth/sign-out", (route) =>
    reply(route, 200, { success: true }),
  );
  await page.route(apiBaseUrl + "/api/v1/admin/categories", (route) => {
    writes.push(route);
  });
  await page.goto(fixtureURL + "?operation");
  const opener = page.getByRole("button", { name: "Open editor" });
  await opener.click();
  const draft = page.getByRole("textbox", { name: "Draft" });
  await draft.fill("Private input");
  const save = page.getByRole("button", { name: "Save", includeHidden: true });
  await save.click();
  const loading = page.getByRole("dialog", { name: "Procesando solicitud" });
  await expect(loading.getByRole("heading")).toBeFocused();
  await expect.poll(() => writes.length).toBe(1);
  async function sent(index: number) {
    await expect.poll(() => writes.length).toBe(index + 1);
    const route = writes[index];
    if (!route) throw new Error("Expected intercepted write");
    return route;
  }
  return {
    writes,
    sent,
    opener,
    draft,
    save,
    loading,
    retry: page.getByRole("button", { name: "Intentar de nuevo" }),
  };
}

async function expectClosed(page: Page, commits: number) {
  await expect(page.locator("dialog")).toHaveCount(0);
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
  await expect(page.locator("output")).toHaveText("Commits " + commits);
  await expect(page.getByRole("button", { name: "Open editor" })).toBeFocused();
}

test("native loading blocks the editor, timeout offers one explicit replay and success closes both dialogs", async ({
  page,
}) => {
  const logs: string[] = [];
  page.on("console", (message) => logs.push(message.text()));
  const { loading, writes, sent, retry, save } = await start(page);
  await expect(page.locator("dialog:modal")).toHaveCount(2);
  await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
  await expect(loading.getByRole("button")).toHaveCount(0);
  await page.mouse.click(4, 4);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await save.evaluate((node) => node.focus());
  await expect(save).not.toBeFocused();
  await updateCaller(page, "Save");
  await page.clock.fastForward(14999);
  await expect(loading).toBeVisible();
  expect(writes).toHaveLength(1);
  await page.clock.fastForward(1);
  await expect(loading).toHaveCount(0);
  const recovery = page.getByRole("dialog", {
    name: "No recibimos una respuesta del servidor a tiempo.",
  });
  await expect(recovery).toContainText("La operación pudo haberse realizado.");
  await expect(recovery.getByRole("button", { name: "Cerrar" })).toBeFocused();
  await expect(page.locator("dialog:modal")).toHaveCount(2);
  const first = (await sent(0)).request();
  await retry.click();
  await expect(loading.getByRole("heading")).toBeFocused();
  await expect(recovery).toHaveCount(0);
  const second = await sent(1);
  const key = await first.headerValue("Idempotency-Key");
  expect(key).toBeTruthy();
  expect(await second.request().headerValue("Idempotency-Key")).toBe(key);
  expect(second.request().postData()).toBe(first.postData());
  await reply(second, 201, { saved: true });
  await expectClosed(page, 1);
  expect(writes).toHaveLength(2);
  const retained = await page.evaluate(() =>
    JSON.stringify({
      localStorage,
      sessionStorage,
      state: history.state,
      url: location.href,
    }),
  );
  for (const value of [key, "Private input"]) {
    if (!value) throw new Error("Expected operation data");
    expect(retained.includes(value)).toBe(false);
    expect(logs.some((message) => message.includes(value))).toBe(false);
  }
  expect(page.context().serviceWorkers()).toHaveLength(0);
});

for (const close of ["Cancelar", "Cerrar", "Escape"]) {
  test(
    close + " preserves the draft and requires review before another action",
    async ({ page }) => {
      const { sent, draft, save, retry, writes } = await start(page);
      await reply(await sent(0), 503, {
        error: { message: "private details" },
      });
      await expect(retry).toBeVisible();
      await expect(page.getByText("private details")).toHaveCount(0);
      await page.mouse.click(4, 4);
      await expect(retry).toBeVisible();
      if (close === "Escape") await page.keyboard.press(close);
      else await page.getByRole("button", { name: close, exact: true }).click();
      await expect(page.locator("dialog:modal")).toHaveCount(1);
      await expect(draft).toHaveValue("Private input");
      await expect(draft).toBeFocused();
      await expect(page.getByText("Review required")).toBeVisible();
      await expect(save).toBeDisabled();
      await draft.press("Enter");
      expect(writes).toHaveLength(1);
      await page.keyboard.press("Escape");
      await expectClosed(page, 0);
    },
  );
}

test("expiry removes replay and keeps only the return to review", async ({
  page,
}) => {
  const { sent, retry, save, writes } = await start(page);
  await (await sent(0)).abort();
  await expect(retry).toBeVisible();
  await retry.focus();
  await page.clock.fastForward(86400000);
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Cerrar" })).toBeFocused();
  await page.getByRole("button", { name: "Volver" }).click();
  await expect(save).toBeDisabled();
  expect(writes).toHaveLength(1);
});

for (const phase of ["pending", "recovery"]) {
  for (const action of ["Retire session", "Unmount editor"]) {
    test(
      action +
        " during " +
        phase +
        " clears the stack and ignores stale feedback",
      async ({ page }) => {
        const { sent, retry, writes } = await start(page);
        const first = await sent(0);
        if (phase === "recovery") {
          await reply(first, 503, {});
          await expect(retry).toBeVisible();
        }
        // Let TanStack Query deliver the sign-out result to the session observer.
        if (action === "Retire session") await page.clock.resume();
        await updateCaller(page, action);
        await expectClosed(page, 0);
        if (phase === "pending") await reply(first, 201, { saved: true });
        await page.clock.fastForward(20000);
        await expectClosed(page, 0);
        expect(writes).toHaveLength(1);
      },
    );
  }
}
