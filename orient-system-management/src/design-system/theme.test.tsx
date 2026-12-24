import { render, screen, fireEvent, act } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createThemeController, ThemeProvider, useTheme } from "./index";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

function Control() {
  const { preference, theme, setPreference } = useTheme();
  return (
    <button onClick={() => setPreference("light")}>
      {preference} {theme}
    </button>
  );
}

test("follows system changes until a preference is selected", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal("matchMedia", () => media);
  const controller = createThemeController();
  const stop = controller.start();
  render(
    <ThemeProvider controller={controller}>
      <Control />
    </ThemeProvider>,
  );
  expect(screen.getByRole("button")).toHaveTextContent("system light");
  media.matches = true;
  act(() => {
    media.dispatchEvent(new Event("change"));
  });
  expect(screen.getByRole("button")).toHaveTextContent("system dark");
  fireEvent.click(screen.getByRole("button"));
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(createThemeController().getSnapshot().preference).toBe("light");
  act(() => controller.setPreference("system"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(localStorage.getItem("manager.theme")).toBeNull();
  stop();
});
test("handles blocked storage and missing matchMedia", () => {
  vi.stubGlobal("matchMedia", undefined);
  vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
    throw new Error("blocked");
  });
  const controller = createThemeController();
  const stop = controller.start();
  expect(controller.getSnapshot().theme).toBe("light");
  controller.setPreference("dark");
  expect(controller.getSnapshot().theme).toBe("dark");
  stop();
});
