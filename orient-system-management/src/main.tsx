import { createThemeController, ThemeProvider } from "./design-system";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App";
import "./styles.css";

const theme = createThemeController();
const stop = theme.start();
if (import.meta.hot) import.meta.hot.dispose(stop);
const root = document.getElementById("root");
if (!root) {
  throw new Error("Missing application root element.");
}

createRoot(root).render(
  <StrictMode>
    <ThemeProvider controller={theme}>
      <App />
    </ThemeProvider>
  </StrictMode>,
);
