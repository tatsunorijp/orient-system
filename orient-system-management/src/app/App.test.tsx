import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { App } from "./App";

test("identifies the Manager in the main heading", () => {
  render(<App />);

  const main = screen.getByRole("main");
  expect(
    within(main).getByRole("heading", {
      level: 1,
      name: "Orient System Manager",
    }),
  ).toBeVisible();
});
