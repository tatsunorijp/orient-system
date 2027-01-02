import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Image } from "./index";

test("renders decorative states without announcements and preserves informative alt text", () => {
  const { container, rerender } = render(<Image state="noImage" />);
  expect(container.querySelector(".lucide-image")).toBeInTheDocument();
  expect(screen.queryByRole("img")).toBeNull();
  rerender(<Image state="loading" />);
  expect(container.querySelector('[data-ui="spinner"]')).toBeInTheDocument();
  expect(container.querySelector('[role="status"], [aria-live]')).toBeNull();
  rerender(<Image state="ready" src="blob:one" alt="" />);
  expect(screen.queryByRole("img")).toBeNull();
  rerender(<Image state="ready" src="blob:one" alt="Green hills" />);
  expect(screen.getByRole("img", { name: "Green hills" })).toHaveAttribute(
    "src",
    "blob:one",
  );
  rerender(<Image state="error" label="Unavailable" />);
  expect(
    screen
      .getByRole("img", { name: "Unavailable" })
      .querySelector(".lucide-image-off"),
  ).toBeInTheDocument();
});

test("a browser failure retires only the failed source", () => {
  const { rerender } = render(
    <Image state="ready" src="blob:bad" alt="Lake" errorLabel="Unavailable" />,
  );
  fireEvent.error(screen.getByRole("img"));
  expect(screen.getByRole("img", { name: "Unavailable" })).toHaveAttribute(
    "data-state",
    "error",
  );
  rerender(<Image state="ready" src="blob:new" alt="Lake" />);
  expect(screen.getByRole("img")).toHaveAttribute("src", "blob:new");
});
