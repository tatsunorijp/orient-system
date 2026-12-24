import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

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
    files: ["src/design-system/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "(^|/)(app|features|api|orient-system-be|backend)(/|$)|^(@tanstack/react-query|react-router(-dom)?)(/|$)",
              message:
                "Keep application, routing and data access outside the design system.",
            },
          ],
        },
      ],
    },
  },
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
  },
);
