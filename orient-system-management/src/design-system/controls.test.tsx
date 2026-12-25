import { render, screen, fireEvent } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import {
  Button,
  IconButton,
  Icon,
  TextField,
  Toast,
  Checkbox,
  Card,
  SidebarItem,
  Separator,
} from "./index";

test("defaults actions to non-submit buttons and respects disabled controls", () => {
  const clicked = vi.fn();
  render(
    <>
      <Button onClick={clicked}>Save</Button>
      <IconButton aria-label="Edit" disabled onClick={clicked}>
        <Icon name="Pencil" />
      </IconButton>
    </>,
  );
  const save = screen.getByRole("button", { name: "Save" });
  expect(save).toHaveAttribute("type", "button");
  fireEvent.click(save);
  fireEvent.click(screen.getByRole("button", { name: "Edit" }));
  expect(clicked).toHaveBeenCalledTimes(1);
});
test("associates labels, hints and errors with native fields", () => {
  render(
    <>
      <TextField label="Code" hint="Generated" readOnly value="A1" />
      <TextField label="Name" error="Required" />
      <Checkbox mixed label="Select all" />
    </>,
  );
  expect(screen.getByLabelText("Code")).toHaveAccessibleDescription(
    "Generated",
  );
  expect(screen.getByLabelText("Code")).toHaveAttribute("readonly");
  expect(screen.getByLabelText("Name")).toBeInvalid();
  expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("Required");
  expect(screen.getByRole("checkbox")).toBePartiallyChecked();
});
test("provides live feedback with optional dismissal", () => {
  const onClick = vi.fn();
  render(
    <>
      <Toast tone="success" title="Saved" />
      <Toast
        tone="error"
        title="Failed"
        dismiss={{ label: "Dismiss", onClick }}
      />
    </>,
  );
  expect(screen.getByRole("status")).toHaveTextContent("Saved");
  expect(screen.getByRole("alert")).toHaveTextContent("Failed");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
  expect(onClick).toHaveBeenCalledOnce();
});
test("preserves link and action names in compact layouts", () => {
  render(
    <>
      <SidebarItem
        icon="Clock"
        label="Schedule"
        href="#schedule"
        current
        collapsed
      />
      <Separator orientation="vertical" />
      <Card title="Hours" menu={{ label: "Options", onClick: vi.fn() }}>
        Open
      </Card>
    </>,
  );
  expect(screen.getByRole("link", { name: "Schedule" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(screen.getByRole("separator")).toHaveAttribute(
    "aria-orientation",
    "vertical",
  );
  expect(screen.getByRole("button", { name: "Options" })).toBeVisible();
});

test("exposes one native sidebar link and suppresses disabled navigation", () => {
  const click = vi.fn();
  const props = {
    label: "Hours",
    icon: "Clock",
    href: "#hours",
    onClick: click,
  } as const;
  const { rerender } = render(<SidebarItem {...props} />);
  const anchor = screen.getByRole("link", { name: "Hours" });
  expect(anchor).toHaveAttribute("href", "#hours");
  fireEvent.click(anchor, { ctrlKey: true });
  expect(click).toHaveBeenCalledOnce();
  rerender(<SidebarItem {...props} disabled />);
  expect(anchor).not.toHaveAttribute("href");
  fireEvent.click(anchor);
  expect(click).toHaveBeenCalledOnce();
});

test("renders an optional section heading and a non-submitting danger action", () => {
  render(
    <Card title="Session" heading="h2">
      <Button variant="danger">Sign out</Button>
    </Card>,
  );
  expect(
    screen.getByRole("heading", { name: "Session", level: 2 }),
  ).toBeVisible();
  const action = screen.getByRole("button", { name: "Sign out" });
  expect(action).toHaveAttribute("type", "button");
  expect(action).toHaveAttribute("data-variant", "danger");
});
