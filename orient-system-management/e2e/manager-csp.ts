import { readFileSync } from "node:fs";

export function managerCsp() {
  const policy = readFileSync("infrastructure/cloudflare/_headers", "utf8")
    .match(/Content-Security-Policy: (.+)/)?.[1]
    ?.replace("<zone>", "example.test");
  if (!policy) throw new Error("Missing Manager CSP");
  return policy;
}
