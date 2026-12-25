import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    coverage: {
      // Only code exercised in Vitest's Node processes contributes hits.
      provider: "v8",
      include: [
        "apps/api/src/**/*.ts",
        "packages/**/*.ts",
        "infrastructure/scripts/target.ts",
        "infrastructure/scripts/staging-target.ts",
      ],
      exclude: ["apps/api/src/env.ts"],
      reporter: ["text", "html", "json-summary"],
      thresholds: {
        statements: 90,
        branches: 84,
        functions: 91,
        lines: 92,
        "apps/api/src/modules/access/domain/**": { branches: 95 },
        "apps/api/src/modules/access/application/**": { branches: 92 },
        "apps/api/src/modules/access/infrastructure/**": { branches: 76 },
        "packages/contracts/**": { branches: 95 },
      },
    },
  },
});
