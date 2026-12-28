import { builtinModules } from "node:module";
import js from "@eslint/js";
import ts from "typescript-eslint";

const workerImports = {
  paths: builtinModules.map((name) => ({
    name,
    message: "Verify Worker support before allowing a Node API.",
  })),
  patterns: [
    { group: ["node:*", "**/infrastructure/scripts/**"] },
    {
      // A named directory before a layer denotes a different module.
      // Local imports such as ../domain/policy.ts remain valid.
      regex: "(^|/)[\\w-]+/(domain|application|infrastructure|presentation)/",
      message: "Use the other module's public entry point.",
    },
  ],
};

export default ts.config(
  { ignores: [".wrangler/**", "dist/**", "coverage/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["apps/api/src/**/*.ts", "packages/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", workerImports],
      "no-restricted-globals": [
        "error",
        "process",
        "Buffer",
        "require",
        "__dirname",
        "__filename",
      ],
    },
  },
  {
    files: [
      "apps/api/src/modules/*/{domain,application}/**/*.ts",
      "packages/access/**/*.ts",
      "packages/catalog/**/*.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          ...workerImports,
          patterns: [
            ...workerImports.patterns,
            {
              group: [
                "hono",
                "hono/**",
                "better-auth",
                "better-auth/**",
                "@better-auth/**",
                "drizzle-orm",
                "drizzle-orm/**",
                "@cloudflare/**",
                "cloudflare:*",
                "**/env.ts",
                "zod",
                "zod/**",
                "**/packages/contracts/**",
                "**/packages/database/**",
                "**/infrastructure/**",
                "**/presentation/**",
                "**/shared/http.ts",
                "**/shared/manager.ts",
              ],
              message:
                "Keep domain and application independent of HTTP, Worker bindings and adapters.",
            },
          ],
        },
      ],
    },
  },
);
