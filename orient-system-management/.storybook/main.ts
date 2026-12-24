import type { StorybookConfig } from "@storybook/react-vite";
export default {
  // Stories declare controls explicitly. Avoid the extra file-watching worker.
  features: { docgenServer: false },
  typescript: { reactDocgen: false },
  stories: ["../src/design-system/**/*.stories.tsx"],
  framework: "@storybook/react-vite",
} satisfies StorybookConfig;
