import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Button, ExpandableSection, Icon, IconButton, Tabs } from "./index";

test("requests disclosure changes without toggling for neighboring actions", () => {
  const change = vi.fn();
  const action = vi.fn();
  function section(expanded: boolean) {
    return (
      <ExpandableSection
        label="Details"
        expanded={expanded}
        onChange={change}
        trailing={<Button onClick={action}>Edit</Button>}
      >
        <Button>Inside</Button>
      </ExpandableSection>
    );
  }
  const { rerender } = render(section(false));
  const button = screen.getByRole("button", {
    name: "Details",
    expanded: false,
  });
  expect(button).toHaveAttribute("type", "button");
  const panel = document.getElementById(
    button.getAttribute("aria-controls") ?? "",
  );
  expect(panel).not.toBeVisible();
  expect(screen.queryByRole("button", { name: "Inside" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(action).toHaveBeenCalledOnce();
  expect(change).not.toHaveBeenCalled();
  button.focus();
  fireEvent.click(button);
  expect(change).toHaveBeenCalledExactlyOnceWith(true);
  expect(panel).not.toBeVisible();
  rerender(section(true));
  expect(button).toHaveFocus();
  expect(button).toHaveAttribute("aria-expanded", "true");
  expect(panel).toContainElement(
    screen.getByRole("button", { name: "Inside" }),
  );
  fireEvent.click(button);
  expect(change).toHaveBeenLastCalledWith(false);
});

test("skips disabled tabs for activation, keyboard focus and selection fallback", () => {
  const onChange = vi.fn();
  render(
    <Tabs
      label="Views"
      value="b"
      onChange={onChange}
      tabs={[
        { id: "a", label: "A", panel: "First" },
        { id: "b", label: "B", panel: "Second", disabled: true },
        { id: "c", label: "C", panel: "Third" },
      ]}
    />,
  );
  const active = screen.getByRole("tab", { selected: true });
  expect(active).toHaveTextContent("A");
  fireEvent.click(screen.getByRole("tab", { name: "B" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(active, { key: "ArrowRight" });
  expect(screen.getByRole("tab", { name: "C" })).toHaveFocus();
  expect(onChange).toHaveBeenCalledExactlyOnceWith("c");
});

test("keeps the six-dot grip decorative inside a named action", () => {
  render(
    <IconButton aria-label="Move">
      <Icon name="GripVertical" />
    </IconButton>,
  );
  const icon = screen
    .getByRole("button", { name: "Move" })
    .querySelector("svg");
  expect(icon).toHaveAttribute("aria-hidden", "true");
  expect(icon).not.toHaveAttribute("tabindex");
  expect(icon?.querySelectorAll("circle")).toHaveLength(6);
});
