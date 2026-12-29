import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { EmptyState, InlineAlert } from "./index";

test("keeps static feedback quiet unless a caller requests a live announcement", () => {
  render(
    <>
      <InlineAlert kind="info" message="Hidden." />
      <InlineAlert
        kind="warning"
        message="Limited availability."
        role="status"
      />
      <InlineAlert kind="error" message="Failed." role="alert" />
    </>,
  );
  expect(screen.getByRole("note")).toHaveTextContent("Hidden.");
  expect(screen.getByRole("status")).toHaveTextContent("Limited availability.");
  expect(screen.getByRole("alert")).toHaveTextContent("Failed.");
  for (const role of ["note", "status", "alert"]) {
    expect(screen.getByRole(role).querySelector("svg")).toHaveAttribute(
      "aria-hidden",
      "true",
    );
  }
});

test("uses a single empty message in either orientation and makes the icon optional", () => {
  const { rerender } = render(<EmptyState message="No matches." />);
  const note = screen.getByRole("note");
  expect(note).toHaveTextContent("No matches.");
  expect(note).toHaveAttribute("data-orientation", "vertical");
  expect(note.querySelector("svg")).toBeNull();
  rerender(
    <EmptyState
      orientation="horizontal"
      icon="Package"
      message="Nothing assigned."
    />,
  );
  expect(note).toHaveAttribute("data-orientation", "horizontal");
  expect(note).toHaveTextContent("Nothing assigned.");
  expect(note.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
});
