import type { Preview } from "@storybook/react-vite";
import { useLayoutEffect, type ReactNode } from "react";
import {
  createThemeController,
  ThemeProvider,
  type ThemePreference,
} from "../src/design-system";
import "../src/styles.css";

const controller = createThemeController();
function PreviewTheme({
  preference,
  children,
}: {
  preference: ThemePreference;
  children: ReactNode;
}) {
  useLayoutEffect(() => {
    controller.setPreference(preference);
    return controller.start();
  }, [preference]);
  return <ThemeProvider controller={controller}>{children}</ThemeProvider>;
}
export default {
  globalTypes: {
    theme: {
      toolbar: {
        title: "Theme",
        icon: "paintbrush",
        items: ["system", "light", "dark"],
        dynamicTitle: true,
      },
    },
  },
  initialGlobals: { theme: "system" },
  parameters: { backgrounds: { disable: true } },
  decorators: [
    (Story, { globals }) => (
      <PreviewTheme preference={globals.theme}>
        <Story />
      </PreviewTheme>
    ),
  ],
} satisfies Preview;
