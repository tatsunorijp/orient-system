import {
  useLayoutEffect,
  useRef,
  useId,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Button, IconButton } from "./Actions";
import { Icon } from "./Icon";

interface ModalProps {
  open: boolean;
  title: string;
  closeLabel: string;
  onClose: () => void;
  children?: ReactNode;
}

function useModalDialog(
  open: boolean,
  initialFocus?: RefObject<HTMLElement | null>,
) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    const previousDialog = opener?.closest("dialog");
    dialog.showModal();
    initialFocus?.current?.focus({ preventScroll: true });
    return () => {
      dialog.close();
      // React may detach the portal before cleanup or leave focus inside it
      // until unmount. Respect native restoration and any newer focus owner.
      const needsFocus = () =>
        document.activeElement === document.body ||
        dialog.contains(document.activeElement);
      if (!needsFocus()) return;
      if (
        opener instanceof HTMLElement &&
        opener.isConnected &&
        !opener.matches(":disabled")
      ) {
        opener.focus({ preventScroll: true });
      }
      if (needsFocus() && previousDialog?.isConnected && previousDialog.open) {
        previousDialog.focus({ preventScroll: true });
      }
    };
  }, [open, initialFocus]);
  return ref;
}

export function Modal({
  open,
  title,
  closeLabel,
  onClose,
  children,
}: ModalProps) {
  const id = useId();
  const ref = useModalDialog(open);
  // An action can disappear in the same commit that mounts a blocker,
  // before the blocker can remember its opener. Only the active native
  // dialog can accept focus, and only repair a lost focus target.
  useLayoutEffect(() => {
    if (ref.current?.open && document.activeElement === document.body)
      ref.current.querySelector("button")?.focus({ preventScroll: true });
  });
  if (!open) return null;
  return createPortal(
    <dialog
      data-ui="modal"
      ref={ref}
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <h2 id={id} className="text-heading-2">
          {title}
        </h2>
        <IconButton
          size="small"
          className="shrink-0"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <Icon name="X" size={16} />
        </IconButton>
      </div>
      {children}
    </dialog>,
    document.body,
  );
}

interface AlertProps extends Omit<ModalProps, "children"> {
  subtitle?: string;
  description?: string;
  cancelLabel?: string;
  action?: { label: string; onClick: () => void };
}
export function Alert({
  subtitle,
  description,
  cancelLabel,
  action,
  ...modal
}: AlertProps) {
  return (
    <Modal {...modal}>
      {(subtitle || description) && (
        <div className="mt-4 grid gap-1.5">
          {subtitle && <strong className="text-label">{subtitle}</strong>}
          {description && (
            <p className="text-body-small text-text-muted">{description}</p>
          )}
        </div>
      )}
      {(cancelLabel || action) && (
        <div className="mt-6 flex flex-wrap gap-3">
          {cancelLabel && (
            <Button variant="secondary" onClick={modal.onClose}>
              {cancelLabel}
            </Button>
          )}
          {action && (
            <Button className="ms-auto" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
        </div>
      )}
    </Modal>
  );
}

export function LoadingModal({
  open,
  title,
  description,
}: {
  open: boolean;
  title: string;
  description?: string;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const ref = useModalDialog(open, heading);
  if (!open) return null;
  return createPortal(
    <dialog
      data-ui="loading-modal"
      closedby="none"
      ref={ref}
      aria-labelledby={id}
      aria-describedby={description ? id + "-description" : undefined}
      onCancel={(event) => event.preventDefault()}
    >
      <svg
        aria-hidden="true"
        width="40"
        height="40"
        viewBox="0 0 40 40"
        fill="none"
        strokeWidth="3"
      >
        <circle cx="20" cy="20" r="18.5" stroke="var(--border)" />
        <path
          d="M20 1.5 A18.5 18.5 0 0 1 38.5 20"
          stroke="var(--focus)"
          strokeLinecap="round"
        />
      </svg>
      <div role="status" className="mt-4 grid gap-2">
        <h2 ref={heading} id={id} className="text-heading-3" tabIndex={-1}>
          {title}
        </h2>
        {description && (
          <p
            id={id + "-description"}
            className="text-body-small text-text-muted"
          >
            {description}
          </p>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
