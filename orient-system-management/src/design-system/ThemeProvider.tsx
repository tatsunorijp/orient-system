import {
  createContext,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { createThemeController } from "./theme";
type Controller = ReturnType<typeof createThemeController>;
const ThemeContext = createContext<Controller | null>(null);
export function ThemeProvider({
  controller,
  children,
}: {
  controller: Controller;
  children: ReactNode;
}) {
  return (
    <ThemeContext.Provider value={controller}>{children}</ThemeContext.Provider>
  );
}
export function useTheme() {
  const controller = useContext(ThemeContext);
  if (!controller) throw new Error("useTheme requires ThemeProvider");
  return {
    ...useSyncExternalStore(controller.subscribe, controller.getSnapshot),
    setPreference: controller.setPreference,
  };
}
