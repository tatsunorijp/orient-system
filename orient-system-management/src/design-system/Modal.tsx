import { useLayoutEffect, useRef, useId, type ReactNode } from "react";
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

export function Modal({
  open,
  title,
  closeLabel,
  onClose,
  children,
}: ModalProps) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, [open]);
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
