import { StrictMode } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Alert, Button, LoadingModal, Modal } from "./index";

test("exposes one named loading status, optional details and no dismissal action", () => {
  const { rerender, unmount } = render(
    <LoadingModal open={false} title="Working" />,
  );
  expect(document.querySelector("dialog")).toBeNull();
  rerender(<LoadingModal open title="Working" description="Please wait." />);
  const dialog = screen.getByRole("dialog", { name: "Working" });
  expect(dialog).toHaveAccessibleDescription("Please wait.");
  expect(dialog).toHaveAttribute("closedby", "none");
  expect(within(dialog).getByRole("status")).toHaveTextContent("Working");
  expect(within(dialog).queryByRole("button")).toBeNull();
  expect(fireEvent(dialog, new Event("cancel", { cancelable: true }))).toBe(
    false,
  );
  fireEvent.click(dialog);
  expect(dialog).toBeVisible();
  rerender(<LoadingModal open title="Finishing" />);
  expect(dialog).toHaveAccessibleName("Finishing");
  expect(dialog).not.toHaveAttribute("aria-describedby");
  unmount();
  expect(document.querySelector("dialog")).toBeNull();
});

test.each(["editor", "confirmation"])(
  "returns to the %s action after close and unmount under Strict Mode",
  (kind) => {
    const onClose = vi.fn();
    function stack(open?: boolean) {
      const props = {
        open: true,
        title: "Details",
        closeLabel: "Close",
        onClose,
      };
      return (
        <StrictMode>
          {kind === "editor" ? (
            <Modal {...props}>
              <Button>Save</Button>
            </Modal>
          ) : (
            <Alert {...props} action={{ label: "Save", onClick: vi.fn() }} />
          )}
          {open != null && <LoadingModal open={open} title="Working" />}
        </StrictMode>
      );
    }
    const { rerender } = render(stack(false));
    const save = screen.getByRole("button", { name: "Save" });
    save.focus();
    for (const after of [false, undefined]) {
      rerender(stack(true));
      expect(screen.getByRole("heading", { name: "Working" })).toHaveFocus();
      rerender(stack(after));
      expect(save).toHaveFocus();
      expect(screen.getAllByRole("dialog")).toHaveLength(1);
      expect(onClose).not.toHaveBeenCalled();
    }
    fireEvent(
      screen.getByRole("dialog"),
      new Event("cancel", { cancelable: true }),
    );
    expect(onClose).toHaveBeenCalledOnce();
  },
);

test("does not attempt to focus an opener disabled while loading", () => {
  function view(loading: boolean, disabled: boolean) {
    return (
      <>
        <Button disabled={disabled}>Start</Button>
        <LoadingModal open={loading} title="Working" />
      </>
    );
  }
  const { rerender } = render(view(false, false));
  const opener = screen.getByRole("button");
  opener.focus();
  const focus = vi.spyOn(opener, "focus");
  rerender(view(true, false));
  rerender(view(true, true));
  rerender(view(false, true));
  expect(focus).not.toHaveBeenCalled();
});

test("does not restore a disconnected opener or take focus from a newer dialog", () => {
  function stack(showButton: boolean, loading: boolean, other: boolean) {
    return (
      <>
        {showButton && <Button>Start</Button>}
        <LoadingModal open={loading} title="Working" />
        <Modal open={other} title="Next" closeLabel="Close" onClose={vi.fn()} />
      </>
    );
  }
  const { rerender } = render(stack(true, false, false));
  const opener = screen.getByRole("button");
  opener.focus();
  const focus = vi.spyOn(opener, "focus");
  rerender(stack(true, true, false));
  rerender(stack(true, true, true));
  const close = screen.getByRole("button", { name: "Close" });
  rerender(stack(true, false, true));
  expect(close).toHaveFocus();
  expect(focus).not.toHaveBeenCalled();
  rerender(stack(true, false, false));
  opener.focus();
  focus.mockClear();
  rerender(stack(true, true, false));
  rerender(stack(false, false, false));
  expect(focus).not.toHaveBeenCalled();
});

test("keeps focus in a confirmation when its action disappears as blocking starts", () => {
  function stack(loading: boolean) {
    return (
      <>
        <Alert
          open
          title="Confirm"
          closeLabel="Close"
          onClose={vi.fn()}
          action={loading ? undefined : { label: "Delete", onClick: vi.fn() }}
        />
        <LoadingModal open={loading} title="Working" />
      </>
    );
  }
  const { rerender } = render(stack(false));
  screen.getByRole("button", { name: "Delete" }).focus();
  rerender(stack(true));
  expect(screen.getByRole("heading", { name: "Working" })).toHaveFocus();
  rerender(stack(false));
  expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
});
