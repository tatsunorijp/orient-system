import { createHash, X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import { get } from "node:https";
import { text } from "node:stream/consumers";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const manager = "https://localhost:5173";
const api = "https://localhost:8787";
const cert = process.env.MANAGER_TLS_CERT;
if (!cert || !process.env.MANAGER_TLS_KEY) throw new Error("Start with ./dev.");
const ca = readFileSync(cert);

async function checkServices() {
  function request(url: string) {
    return new Promise<import("node:http").IncomingMessage>(
      (resolve, reject) => {
        get(
          url,
          {
            ca,
            headers: { Origin: manager },
            signal: AbortSignal.timeout(10000),
          },
          resolve,
        ).on("error", reject);
      },
    );
  }
  const config = await request(manager + "/config.json");
  if (
    config.statusCode !== 200 ||
    JSON.parse(await text(config)).apiBaseUrl !== api
  )
    throw new Error("Check the Manager's public/config.json.");
  const session = await request(api + "/api/v1/admin/session");
  if (
    session.statusCode !== 401 ||
    session.headers["access-control-allow-origin"] !== manager ||
    session.headers["access-control-allow-credentials"] !== "true" ||
    JSON.parse(await text(session)).error?.code !== "UNAUTHENTICATED"
  )
    throw new Error("Unexpected response from the local session endpoint.");
  console.log(
    "Local HTTPS, Manager configuration, CORS and signed-out session passed.",
  );
}

async function openManager(
  credentials: { email: string; password: string } | null,
) {
  // Only this temporary Chromium profile accepts the generated localhost key.
  const publicKey = new X509Certificate(ca).publicKey;
  const pin = createHash("sha256")
    .update(publicKey.export({ type: "spki", format: "der" }))
    .digest("base64");
  const browser = await chromium.launch({
    headless: false,
    args: [`--ignore-certificate-errors-spki-list=${pin}`],
  });
  try {
    const page = await browser.newPage({ viewport: null });
    if (credentials) {
      await page.goto(manager + "/login");
      if (new URL(page.url()).origin !== manager)
        throw new Error("Unexpected origin.");
      await page
        .locator('input[autocomplete="username"]')
        .fill(credentials.email);
      await page
        .locator('input[autocomplete="current-password"]')
        .fill(credentials.password);
      const response = page.waitForResponse(
        (res) =>
          res.url() === api + "/api/auth/sign-in/email" &&
          res.request().method() === "POST",
        { timeout: 20000 },
      );
      await page.locator('button[type="submit"]').click();
      const status = (await response).status();
      if (status !== 200)
        throw new Error(
          `Sign-in returned HTTP ${status}. Check the local demo account.`,
        );
      await page.waitForURL(manager + "/dashboard", { timeout: 10000 });
      await page.getByRole("navigation").waitFor({ timeout: 10000 });
    } else await page.goto(manager);
    console.log("Close the Manager tab or press Ctrl+C to stop both services.");
    await page.waitForEvent("close", { timeout: 0 });
  } finally {
    await browser.close();
  }
}

// Read the private pipe before Vite starts listening for parent shutdown on EOF.
const credentials = JSON.parse(await text(process.stdin));
const server = await createServer();
try {
  await server.listen();
  console.log(`Manager: ${manager}   API: ${api}`);
  if (process.argv[2] === "--check") await checkServices();
  else if (process.argv[2] === "--servers") {
    console.log(`Local certificate: ${cert}`);
    console.log("Press Ctrl+C to stop both services.");
    await new Promise<void>((resolve) => {
      process.once("SIGINT", resolve);
      process.once("SIGTERM", resolve);
    });
  } else await openManager(credentials);
} catch (error) {
  console.error(
    error instanceof Error
      ? error.message.split("\n")[0]
      : "Local startup failed.",
  );
  if (error instanceof Error && error.message.includes("browserType.launch"))
    console.error(
      "Run ./dev setup to install Chromium or ./dev --servers to use your own browser.",
    );
  process.exitCode = 1;
} finally {
  await server.close();
}
