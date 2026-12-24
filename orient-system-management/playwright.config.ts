import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4173";

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  use: { baseURL },
  webServer: [
    {
      command: "vite preview --host 127.0.0.1 --port 4173 --strictPort",
      url: baseURL,
    },
    {
      command:
        "vite preview --bypass-lock --outDir storybook-static --host 127.0.0.1 --port 4174 --strictPort",
      url: "http://127.0.0.1:4174",
    },
  ],
});
