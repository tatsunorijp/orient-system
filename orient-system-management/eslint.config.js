import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

const backend = {
  regex: "(^|/)(orient-system-be|backend)(/|$)",
  message: "Use the HTTP contract. Do not import backend code.",
};
const routing = {
  regex: "^react-router(-dom)?(/|$)",
  message: "Keep routing in the app or feature pages.",
};
const designSystem = {
  regex: "(^|/)design-system/",
  message: "Import UI from the design system public entry point.",
};

function boundaries(area, ...patterns) {
  return {
    files: [`src/${area}/**/*.{ts,tsx}`],
    rules: {
      "no-restricted-imports": ["error", { patterns: [backend, ...patterns] }],
    },
  };
}

export default defineConfig(
  globalIgnores([
    "dist/",
    "storybook-static/",
    "playwright-report/",
    "test-results/",
    "blob-report/",
  ]),
  js.configs.recommended,
  {
    files: ["**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommended],
    rules: {
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}", ".storybook/**/*.{ts,tsx}"],
    extends: [reactHooks.configs.flat.recommended],
    rules: { "no-restricted-imports": ["error", { patterns: [backend] }] },
  },
  boundaries("design-system", routing, {
    regex:
      "(^|/)(app|features|api|shared/config)(/|$)|^@tanstack/(react-query|query-core)(/|$)",
    message:
      "Keep application, configuration and data access outside the design system.",
  }),
  boundaries("shared", routing, {
    regex: "(^|/)(app|features|design-system)(/|$)",
    message: "Shared infrastructure cannot depend on UI or features.",
  }),
  boundaries("features", designSystem, {
    regex: "(^|/)app(/|$)",
    message: "Features cannot depend on app composition.",
  }),
  boundaries("app", designSystem, {
    regex: "(^|/)features/[^/]+/",
    message: "Use the feature public entry point.",
  }),
);
