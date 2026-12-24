import { defineConfig } from "vite";
import { uiPlugins } from "../vite.config";

// The catalog must not serve or copy installation settings from public/.
export default defineConfig({ plugins: uiPlugins(), publicDir: false });
