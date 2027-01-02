import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { input, password } from "@inquirer/prompts";
import { unstable_dev } from "wrangler";
import { checkTarget, selection } from "./target.ts";

const manager = "../orient-system-management";
const config = join(manager, "public/config.json");
const target = selection(["--instance", "demo", "--env", "local"]);

function configure(setup: boolean) {
  const worker = JSON.parse(readFileSync(target.configPath, "utf8"));
  checkTarget(target, worker);
  if (
    worker.vars.API_ORIGIN !== "https://localhost:8787" ||
    worker.vars.MANAGER_ORIGIN !== "https://localhost:5173"
  )
    throw new Error("Restore the localhost origins in wrangler.json.");

  if (setup) {
    if (!existsSync(".dev.vars")) {
      writeFileSync(
        ".dev.vars",
        `BETTER_AUTH_SECRET=${randomBytes(48).toString("base64url")}\n`,
        {
          flag: "wx",
          mode: 0o600,
        },
      );
    }
    if (!existsSync(config)) {
      mkdirSync(join(manager, "public"), { recursive: true });
      copyFileSync(
        join(manager, "config.example.json"),
        config,
        constants.COPYFILE_EXCL,
      );
    }
  }
  if (!existsSync(".dev.vars") || !existsSync(config))
    throw new Error("Run ./dev setup first.");
  if (
    JSON.parse(readFileSync(config, "utf8")).apiBaseUrl !==
    worker.vars.API_ORIGIN
  )
    throw new Error(
      "Check Manager public/config.json. This command requires https://localhost:8787.",
    );
  const vars = parseEnv(readFileSync(".dev.vars", "utf8"));
  if (
    (vars.BETTER_AUTH_SECRET?.length ?? 0) < 32 ||
    vars.CURRENCY !== undefined ||
    vars.API_ORIGIN ||
    vars.MANAGER_ORIGIN
  )
    throw new Error(
      "Check .dev.vars. Set a local BETTER_AUTH_SECRET of at least 32 characters and leave CURRENCY and origins in wrangler.json.",
    );
}

function certificate(dir: string) {
  const cert = join(dir, "localhost.pem");
  const key = join(dir, "localhost.key");
  const options = join(dir, "openssl.cnf");
  writeFileSync(
    options,
    `[req]
prompt=no
distinguished_name=dn
x509_extensions=ext
[dn]
CN=localhost
[ext]
subjectAltName=DNS:localhost
`,
  );
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-keyout",
      key,
      "-out",
      cert,
      "-config",
      options,
    ],
    { stdio: "ignore" },
  );
  return { cert, key };
}

function serverCertificate(dir: string, mode: string | undefined) {
  const { MANAGER_TLS_CERT: cert, MANAGER_TLS_KEY: key } = process.env;
  if (mode !== "--servers" || (!cert && !key)) return certificate(dir);
  if (!cert || !key)
    throw new Error("Set both MANAGER_TLS_CERT and MANAGER_TLS_KEY.");
  return { cert: resolve("..", cert), key: resolve("..", key) };
}

async function start(mode: string | undefined, dir: string) {
  // Wrangler can wait indefinitely for a busy port before reporting readiness.
  const probe = createServer();
  try {
    probe.listen(8787, "127.0.0.1");
    await once(probe, "listening");
  } catch {
    throw new Error("Cannot bind the local API. Check port 8787.");
  } finally {
    probe.close();
  }
  const { cert, key } = serverCertificate(dir, mode);
  if (mode === "--login" && (!process.stdin.isTTY || !process.stdout.isTTY))
    throw new Error("Use an interactive terminal for ./dev --login.");
  const credentials =
    mode === "--login"
      ? {
          email: await input({ message: "Local demo email" }),
          password: await password({
            message: "Local demo password",
            toggleMask: false,
          }),
        }
      : null;
  const worker = await unstable_dev("apps/api/src/index.ts", {
    config: target.configPath,
    local: true,
    port: 8787,
    localProtocol: "https",
    httpsCertPath: cert,
    httpsKeyPath: key,
    logLevel: "error",
    experimental: {
      forceLocal: true,
      watch: true,
      disableExperimentalWarning: true,
    },
  });
  try {
    if (worker.port !== 8787) throw new Error("Free port 8787 and retry.");
    const child = spawn(
      process.execPath,
      ["scripts/local.ts", ...(mode ? [mode] : [])],
      {
        cwd: manager,
        env: { ...process.env, MANAGER_TLS_CERT: cert, MANAGER_TLS_KEY: key },
        stdio: ["pipe", "inherit", "inherit"],
      },
    );
    const stop = () => child.kill();
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
    // Keep local credentials out of arguments, environment variables and files.
    child.stdin.end(JSON.stringify(credentials));
    const [code, signal] = await once(child, "exit");
    process.exitCode =
      code ?? (signal === "SIGINT" || signal === "SIGTERM" ? 0 : 1);
  } finally {
    await worker.stop();
  }
}

try {
  const mode = process.argv[2];
  configure(mode === "setup");
  if (mode === "setup") {
    execFileSync("pnpm", ["db:migrate"], { stdio: "inherit" });
    console.log(
      "Setup complete. Run ./dev or create a local account with ./dev user.",
    );
  } else {
    const dir = mkdtempSync(join(tmpdir(), "orient-local-"));
    // Wrangler can exit directly on a terminal signal.
    process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
    await start(mode, dir);
  }
} catch (error) {
  console.error(
    error instanceof Error && error.constructor === Error
      ? error.message
      : "Local startup failed. Check the demo configuration, OpenSSL and ports 5173 and 8787.",
  );
  process.exitCode = 1;
}
