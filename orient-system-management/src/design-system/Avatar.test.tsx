import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { Avatar } from "./index";

test.each([
  ["  álex   de  León ", "ÁL"],
  ["林", "林"],
  ["王 明", "王明"],
  ["e\u0301mile 👩🏽‍🍳", "E\u0301👩🏽‍🍳"],
  ["ßeta Miller", "SM"],
  ["z".repeat(120), "Z"],
  ["  ", "?"],
])("derives at most two graphemes from %s", (name, expected) => {
  render(<Avatar name={name} />);
  const avatar = screen.getByText(expected);
  expect(avatar).toHaveAttribute("aria-hidden", "true");
  expect(avatar).toHaveAttribute("data-size", "medium");
});

test("leaves interaction and naming to the enclosing link", () => {
  render(
    <a href="/example" aria-label="Example">
      <Avatar name="Demo" size="large" />
    </a>,
  );
  expect(screen.getByRole("link", { name: "Example" })).toHaveTextContent("D");
  expect(screen.getByText("D")).toHaveAttribute("data-size", "large");
  expect(screen.queryByRole("button")).toBeNull();
});
