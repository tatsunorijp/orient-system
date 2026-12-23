import { builtinModules } from "node:module";
import js from "@eslint/js";
import ts from "typescript-eslint";
export default ts.config(
  { ignores: [".wrangler/**", "dist/**"] },
  js.configs.recommended,
  ...ts.configs.recommended,
  {
    files: ["apps/api/src/**/*.ts", "packages/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: builtinModules.map((name) => ({
            name,
            message: "Verify Worker support before allowing a Node API.",
          })),
          patterns: ["node:*", "**/infrastructure/scripts/**"],
        },
      ],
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
);
