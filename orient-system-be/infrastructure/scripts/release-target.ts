import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { z } from "zod";
import { selection } from "./target.ts";
import { stagingInventory, stagingTarget } from "./staging-target.ts";

const workerId = z.union([z.string().regex(/^[a-f0-9]{32}$/), z.uuid()]);
const approval = z.strictObject({
  instance: z.string(),
  inventory: z.record(z.string(), z.string()),
  manifest: z.unknown(),
  apiId: workerId,
  managerId: workerId,
  reviewUntil: z.iso.datetime(),
  layout: z.string(),
});

// A new migration or a change to infrastructure requires operator review.
export function layout() {
  const sql = "packages/database/migrations";
  const hash = createHash("sha256");
  const files = [
    "infrastructure/cloudflare/staging.example.json",
    "../orient-system-management/infrastructure/cloudflare/staging.example.json",
    "../orient-system-management/infrastructure/cloudflare/_headers",
    ...readdirSync(sql)
      .filter((f) => f.endsWith(".sql"))
      .sort()
      .map((f) => sql + "/" + f),
  ];
  for (const file of files)
    hash.update(JSON.stringify([file, readFileSync(file, "utf8")]));
  return hash.digest("hex");
}

export function releaseTarget(raw: unknown, now = Date.now()) {
  const data = approval.parse(raw);
  const target = selection(["--instance", data.instance, "--env", "staging"]);
  if (
    data.instance === "example" ||
    data.apiId === data.managerId ||
    data.layout !== layout() ||
    Date.parse(data.reviewUntil) <= now
  )
    throw new Error("Review the staging inventory");
  const staging = stagingTarget(
    target,
    stagingInventory(data.inventory),
    data.manifest,
  );
  return { ...staging, apiId: data.apiId, managerId: data.managerId };
}

export function verifyBindings(
  target: ReturnType<typeof releaseTarget>,
  raw: unknown,
  afterDeploy = false,
) {
  const bindings = z
    .array(z.object({ name: z.string(), type: z.string() }).passthrough())
    .parse(raw);
  const check = (name: string, fields: Record<string, string>) => {
    const selected = bindings.filter((b) => b.name === name);
    if (
      selected.length !== 1 ||
      Object.entries(fields).some(
        ([field, value]) => selected[0][field] !== value,
      )
    )
      throw new Error("API binding mismatch");
  };
  check("DB", { type: "d1", id: target.db.database_id });
  check("BETTER_AUTH_SECRET", { type: "secret_text" });
  // The first media release can attach a privately reviewed, previously unbound bucket.
  const media = bindings.find((b) => b.name === "MEDIA");
  if (afterDeploy && !media) throw new Error("Missing media binding");
  if (media) {
    check("MEDIA", { type: "r2_bucket", bucket_name: target.media.bucket });
    if ((media.jurisdiction ?? "default") !== target.media.jurisdiction)
      throw new Error("Unexpected jurisdiction");
  }
  if (afterDeploy)
    check("CURRENCY", {
      type: "plain_text",
      text: z
        .object({ vars: z.object({ CURRENCY: z.string() }) })
        .parse(target.config).vars.CURRENCY,
    });
  check("ENVIRONMENT", { type: "plain_text", text: "staging" });
  check("API_ORIGIN", { type: "plain_text", text: target.apiOrigin });
  check("MANAGER_ORIGIN", { type: "plain_text", text: target.managerOrigin });
}

export function uploadedVersion(output: string, name: string, id: string) {
  const entries = output
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .filter((row) => row.type === "version-upload");
  return z
    .tuple([
      z.object({
        worker_name: z.literal(name),
        worker_tag: z.literal(id),
        version_id: z.uuid(),
        preview_url: z.null().optional(),
        preview_alias_url: z.null().optional(),
      }),
    ])
    .parse(entries)[0].version_id;
}
