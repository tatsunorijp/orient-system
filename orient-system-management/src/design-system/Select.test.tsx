import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Select } from "./index";

const options = [
  { value: "a", label: "Apple" },
  { value: "b", label: "Berry", disabled: true },
  { value: "c", label: "Cherry" },
  { value: "p", label: "Pear" },
  { value: "pl", label: "Plum" },
];
const props = {
  label: "Fruit",
  placeholder: "Choose fruit",
  options,
  value: null,
};
function activeOption(trigger: HTMLElement) {
  const id = trigger.getAttribute("aria-activedescendant");
  return id ? document.getElementById(id) : null;
}

test("keeps the value controlled through selection, replacement and clearing", () => {
  const change = vi.fn();
  const { rerender } = render(<Select {...props} onValueChange={change} />);
  const trigger = screen.getByRole("combobox", { name: "Fruit" });
  fireEvent.click(trigger);
  expect(screen.getByRole("listbox")).toHaveAccessibleName("Fruit");
  fireEvent.click(screen.getByRole("option", { name: "Berry" }));
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("option", { name: "Cherry" }));
  expect(change).toHaveBeenCalledExactlyOnceWith("c");
  expect(trigger).toHaveFocus();
  expect(trigger).toHaveTextContent("Choose fruit");
  rerender(<Select {...props} value="c" onValueChange={change} />);
  fireEvent.click(trigger);
  expect(screen.getByRole("option", { selected: true })).toHaveTextContent(
    "Cherry",
  );
  fireEvent.click(screen.getByRole("option", { name: "Apple" }));
  expect(change).toHaveBeenLastCalledWith("a");
  rerender(<Select {...props} value="a" onValueChange={change} />);
  expect(trigger).toHaveTextContent("Apple");
  for (const value of [null, "missing"]) {
    rerender(<Select {...props} value={value} onValueChange={change} />);
    expect(trigger).toHaveTextContent("Choose fruit");
  }
  expect(change).toHaveBeenCalledTimes(2);
});

test("separates active and selected options, wraps and skips disabled items", () => {
  const change = vi.fn();
  render(<Select {...props} value="a" onValueChange={change} />);
  const trigger = screen.getByRole("combobox");
  const press = (key: string) => fireEvent.keyDown(trigger, { key });
  press("Enter");
  press("ArrowDown");
  expect(activeOption(trigger)).toHaveTextContent("Cherry");
  expect(screen.getByRole("option", { selected: true })).toHaveTextContent(
    "Apple",
  );
  press("Home");
  press("ArrowUp");
  expect(activeOption(trigger)).toHaveTextContent("Plum");
  press("ArrowDown");
  expect(activeOption(trigger)).toHaveTextContent("Apple");
  press("End");
  expect(activeOption(trigger)).toHaveTextContent("Plum");
  press("p");
  expect(activeOption(trigger)).toHaveTextContent("Pear");
  press("l");
  expect(activeOption(trigger)).toHaveTextContent("Plum");
  expect(change).not.toHaveBeenCalled();
  press(" ");
  expect(change).toHaveBeenCalledExactlyOnceWith("pl");
  expect(trigger).toHaveAttribute("aria-expanded", "false");
});

test("dismisses on blur, outside pointer, Escape, Tab or trigger toggle without committing", () => {
  const change = vi.fn();
  render(<Select {...props} onValueChange={change} />);
  const trigger = screen.getByRole("combobox");
  for (const dismiss of [
    () => fireEvent.blur(trigger),
    () => fireEvent.pointerDown(document.body),
    () => fireEvent.keyDown(trigger, { key: "Escape" }),
    () => fireEvent.keyDown(trigger, { key: "Tab" }),
    () => fireEvent.click(trigger),
  ]) {
    fireEvent.click(trigger);
    expect(screen.getByRole("listbox")).toBeVisible();
    dismiss();
    expect(screen.queryByRole("listbox")).toBeNull();
  }
  expect(change).not.toHaveBeenCalled();
});

test("associates unique labels, required state and error or supporting text", () => {
  render(
    <>
      <Select
        {...props}
        required
        supportingText="Choose one"
        error="Required"
        onValueChange={vi.fn()}
      />
      <Select
        {...props}
        label="Alternative"
        supportingText="Choose one"
        onValueChange={vi.fn()}
      />
    </>,
  );
  const first = screen.getByRole("combobox", { name: "Fruit" });
  const second = screen.getByRole("combobox", { name: "Alternative" });
  expect(first.id).not.toEqual(second.id);
  expect(first).toBeRequired();
  expect(first).toBeInvalid();
  expect(first).toHaveAccessibleDescription("Required");
  expect(second).toHaveAccessibleDescription("Choose one");
  fireEvent.click(first);
  const listId = screen.getByRole("listbox").id;
  expect(first).toHaveAttribute("aria-controls", listId);
  fireEvent.click(second);
  expect(screen.getByRole("listbox").id).not.toBe(listId);
});

test("submits only an enabled current value and never submits from the trigger", () => {
  const submit = vi.fn();
  const field = (value: string | null, disabled = false) => (
    <form aria-label="Order" onSubmit={submit}>
      <Select
        {...props}
        name="fruit"
        value={value}
        disabled={disabled}
        onValueChange={vi.fn()}
      />
    </form>
  );
  const { rerender } = render(field("c"));
  const form = screen.getByRole<HTMLFormElement>("form");
  fireEvent.click(within(form).getByRole("combobox"));
  expect(submit).not.toHaveBeenCalled();
  expect(new FormData(form).getAll("fruit")).toEqual(["c"]);
  for (const state of [
    field("c", true),
    field(null),
    field("stale"),
    field("b"),
  ]) {
    rerender(state);
    expect(new FormData(form).has("fruit")).toBe(false);
  }
});

test("empty, unavailable and disabled lists cannot open or commit", () => {
  const change = vi.fn();
  const { rerender } = render(
    <Select {...props} disabled onValueChange={change} />,
  );
  const trigger = screen.getByRole("combobox");
  expect(trigger).toBeDisabled();
  for (const list of [
    [],
    options.map((option) => ({ ...option, disabled: true })),
  ]) {
    rerender(<Select {...props} options={list} onValueChange={change} />);
    expect(trigger).toBeDisabled();
    fireEvent.click(trigger);
    expect(screen.queryByRole("listbox")).toBeNull();
  }
  expect(change).not.toHaveBeenCalled();
});
