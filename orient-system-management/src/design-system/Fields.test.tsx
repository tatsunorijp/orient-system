import { createRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import imageStory from "./ImageUploadField.stories";
import { TextArea, TextField, ImageUploadField } from "./index";

const password = {
  label: "Access code",
  type: "password",
  showPasswordLabel: "Reveal code",
  hidePasswordLabel: "Conceal code",
} as const;

test("keeps the native input, ref and uncontrolled form value across visibility changes", () => {
  const ref = createRef<HTMLInputElement>();
  const submit = vi.fn();
  const blur = vi.fn();
  render(
    <form aria-label="Example" onSubmit={submit}>
      <TextField
        {...password}
        ref={ref}
        id="code"
        name="access"
        className="custom"
        autoComplete="current-password"
        required
        defaultValue="initial"
        onBlur={blur}
      />
    </form>,
  );
  const input = screen.getByLabelText("Access code");
  expect(ref.current).toBe(input);
  ref.current?.focus();
  expect(input).toHaveFocus();
  expect(input).toHaveAttribute("id", "code");
  expect(input).toHaveAttribute("type", "password");
  expect(input).toHaveClass("text-body-small", "custom");
  expect(input).toBeRequired();
  expect(input).toHaveValue("initial");
  fireEvent.change(input, { target: { value: "edited" } });
  const toggle = screen.getByRole("button", { name: "Reveal code" });
  expect(toggle).toHaveAttribute("type", "button");
  expect(toggle).not.toHaveAttribute("aria-pressed");
  fireEvent.click(toggle);
  expect(toggle).toHaveAccessibleName("Conceal code");
  expect(input).toHaveAttribute("type", "text");
  expect(input).toHaveAttribute("autocomplete", "current-password");
  expect(input).toHaveFocus();
  expect(blur).not.toHaveBeenCalled();
  const form = screen.getByRole<HTMLFormElement>("form");
  expect(new FormData(form).get("access")).toBe("edited");
  fireEvent.click(toggle);
  expect(ref.current).toBe(input);
  expect(input).toHaveAttribute("type", "password");
  expect(input).toHaveValue("edited");
  expect(submit).not.toHaveBeenCalled();
  toggle.focus();
  expect(blur).toHaveBeenCalledOnce();
});

test("preserves controlled edits and combines caller descriptions with the hint or error", () => {
  const change = vi.fn();
  function field(value: string, error?: string) {
    return (
      <>
        <span id="help">Example only.</span>
        <TextField
          {...password}
          value={value}
          onChange={change}
          aria-describedby="help"
          placeholder="Enter a code"
          hint="Check the code."
          error={error}
        />
      </>
    );
  }
  const { rerender } = render(field(""));
  const input = screen.getByPlaceholderText("Enter a code");
  expect(input).not.toHaveAttribute("autocomplete");
  expect(input).toHaveAccessibleDescription("Example only. Check the code.");
  fireEvent.click(screen.getByRole("button"));
  fireEvent.change(input, { target: { value: "edited" } });
  expect(change).toHaveBeenCalledOnce();
  expect(input).toHaveValue("");
  rerender(field("edited", "Try again."));
  expect(input).toHaveValue("edited");
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription("Example only. Try again.");
  expect(screen.queryByText("Check the code.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Conceal code" }));
  expect(input).toHaveValue("edited");
  expect(input).toHaveAttribute("type", "password");
  expect(change).toHaveBeenCalledOnce();
});

test("allows read-only visibility and resets it when disabled, even after re-enabling", () => {
  const props = { ...password, readOnly: true, value: "example" };
  const { rerender } = render(<TextField {...props} />);
  const input = screen.getByLabelText("Access code");
  const toggle = screen.getByRole("button");
  fireEvent.click(toggle);
  expect(input).toHaveAttribute("readonly");
  expect(input).toHaveAttribute("type", "text");
  rerender(<TextField {...props} disabled />);
  expect(input).toBeDisabled();
  expect(toggle).toBeDisabled();
  expect(toggle).toHaveAccessibleName("Reveal code");
  fireEvent.click(toggle);
  expect(input).toHaveAttribute("type", "password");
  rerender(<TextField {...props} />);
  expect(toggle).toBeEnabled();
  expect(input).toHaveAttribute("type", "password");
});

test("keeps text and email fields free of password actions", () => {
  const ref = createRef<HTMLInputElement>();
  render(
    <>
      <TextField label="Name" ref={ref} />
      <TextField label="Email" type="email" autoComplete="email" />
    </>,
  );
  expect(ref.current).toBe(screen.getByRole("textbox", { name: "Name" }));
  expect(ref.current).toHaveAttribute("type", "text");
  const email = screen.getByRole("textbox", { name: "Email" });
  expect(email).toHaveAttribute("type", "email");
  expect(email).toHaveAttribute("autocomplete", "email");
  expect(screen.queryByRole("button")).toBeNull();
});

test("exposes a native multiline ref and preserves uncontrolled edits and external descriptions", () => {
  const ref = createRef<HTMLTextAreaElement>();
  function notes(error?: string) {
    return (
      <>
        <span id="context">Optional.</span>
        <TextArea
          ref={ref}
          label="Notes"
          id="notes"
          aria-describedby="context"
          hint="Multiple lines."
          defaultValue="Draft"
          error={error}
        />
      </>
    );
  }
  const { rerender } = render(notes());
  const input = screen.getByRole("textbox", { name: "Notes" });
  expect(ref.current).toBe(input);
  expect(input).toBeInstanceOf(HTMLTextAreaElement);
  expect(input).toHaveAttribute("id", "notes");
  expect(input).toHaveAccessibleDescription("Optional. Multiple lines.");
  fireEvent.change(input, { target: { value: "First\nSecond" } });
  rerender(notes("Check the text."));
  expect(input).toHaveValue("First\nSecond");
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription("Optional. Check the text.");
  expect(screen.queryByText("Multiple lines.")).toBeNull();
});

test("keeps controlled multiline values, read-only and disabled state with the caller", () => {
  const change = vi.fn();
  const props = { label: "Notes", value: "Draft", onChange: change };
  const { rerender } = render(<TextArea {...props} />);
  const input = screen.getByLabelText("Notes");
  fireEvent.change(input, { target: { value: "Proposed" } });
  expect(change).toHaveBeenCalledOnce();
  expect(input).toHaveValue("Draft");
  rerender(<TextArea {...props} value="Updated" readOnly aria-invalid />);
  expect(input).toHaveValue("Updated");
  expect(input).toHaveAttribute("readonly");
  expect(input).toBeInvalid();
  rerender(<TextArea {...props} disabled />);
  expect(input).toBeDisabled();
});

test.each(["decimal", "numeric"] as const)(
  "keeps %s keyboard input as text",
  (inputMode) => {
    render(
      <TextField label="Value" inputMode={inputMode} error="Check value." />,
    );
    const input = screen.getByRole("textbox", { name: "Value" });
    expect(input).toHaveAttribute("inputmode", inputMode);
    expect(input).toHaveAccessibleDescription("Check value.");
    for (const value of ["00", "001.", "001,0", "0.010", ""]) {
      fireEvent.change(input, { target: { value } });
      expect(input).toHaveValue(value);
    }
  },
);

test("emits only selected files, preserves the caller preview on cancel and allows reselection", () => {
  const file = new File(["example"], "sample.png");
  const onSelect = vi.fn();
  const onRemove = vi.fn();
  const props = {
    label: "Picture",
    selectLabel: "Choose file",
    removeLabel: "Remove picture",
    hint: "Choose locally.",
    accept: "image/*",
    onSelect,
    onRemove,
    preview: { src: "blob:first", alt: "First" },
  };
  const { rerender } = render(<ImageUploadField {...props} />);
  const input = screen.getByLabelText("Picture");
  expect(input).toHaveAccessibleName("Picture Choose file");
  expect(input).toHaveAccessibleDescription("Choose locally.");
  expect(input).toHaveAttribute("type", "file");
  expect(input).toHaveAttribute("accept", "image/*");
  expect(input).not.toHaveAttribute("multiple");
  fireEvent.change(input, { target: { files: [file] } });
  fireEvent(input, new Event("cancel"));
  fireEvent.change(input, { target: { files: [] } });
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(file);
  expect(screen.getByRole("img", { name: "First" })).toHaveAttribute(
    "src",
    "blob:first",
  );
  fireEvent.change(input, { target: { files: [file] } });
  expect(onSelect).toHaveBeenCalledTimes(2);
  rerender(
    <ImageUploadField {...props} preview={{ src: "blob:next", alt: "Next" }} />,
  );
  expect(screen.getByRole("img", { name: "Next" })).toHaveAttribute(
    "src",
    "blob:next",
  );
  expect(onRemove).not.toHaveBeenCalled();
  const remove = screen.getByRole("button", { name: "Remove picture" });
  expect(remove).toHaveAttribute("type", "button");
  fireEvent.click(remove);
  expect(onRemove).toHaveBeenCalledOnce();
  expect(input).toHaveFocus();
  rerender(<ImageUploadField {...props} preview={undefined} />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(screen.queryByRole("button")).toBeNull();
  rerender(<ImageUploadField {...props} preview={undefined} hasImage />);
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Remove picture" }));
  expect(onRemove).toHaveBeenCalledTimes(2);
  expect(input).toHaveFocus();
  rerender(<ImageUploadField {...props} disabled error="Invalid file." />);
  expect(input).toBeDisabled();
  expect(input).toBeInvalid();
  expect(input).toHaveAccessibleDescription("Invalid file.");
  expect(screen.getByRole("button")).toBeDisabled();
});

test("the image example releases only retired previews, including on unmount", () => {
  const createObjectURL = vi
    .fn()
    .mockReturnValueOnce("blob:first")
    .mockReturnValueOnce("blob:second")
    .mockReturnValueOnce("blob:third");
  const revokeObjectURL = vi.fn();
  vi.stubGlobal(
    "URL",
    class extends URL {
      static createObjectURL = createObjectURL;
      static revokeObjectURL = revokeObjectURL;
    },
  );
  try {
    const Example = imageStory.component;
    const { unmount } = render(<Example {...imageStory.args} />);
    const file = new File(["preview"], "sample.png");
    const picker = screen.getByLabelText("Imagen");
    const select = () =>
      fireEvent.change(picker, { target: { files: [file] } });
    select();
    fireEvent(picker, new Event("cancel"));
    expect(revokeObjectURL).not.toHaveBeenCalled();
    select();
    expect(revokeObjectURL.mock.calls).toEqual([["blob:first"]]);
    fireEvent.click(screen.getByRole("button", { name: "Quitar imagen" }));
    expect(revokeObjectURL.mock.calls).toEqual([
      ["blob:first"],
      ["blob:second"],
    ]);
    select();
    unmount();
    expect(revokeObjectURL.mock.calls).toEqual([
      ["blob:first"],
      ["blob:second"],
      ["blob:third"],
    ]);
  } finally {
    vi.unstubAllGlobals();
  }
});
