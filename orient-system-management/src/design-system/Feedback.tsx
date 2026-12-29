import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

interface DismissAction {
  label: string;
  onClick: () => void;
}
export function Card({
  variant = "outlined",
  heading: Heading = "strong",
  title,
  icon,
  menu,
  children,
}: {
  heading?: "strong" | "h2" | "h3";
  variant?: "outlined" | "elevated" | "plain";
  title: string;
  icon?: IconName;
  menu?: DismissAction;
  children?: ReactNode;
}) {
  return (
    <div data-ui="card" data-variant={variant}>
      <div className="flex items-center gap-3">
        {icon && (
          <span className="grid size-10 shrink-0 place-items-center bg-selection text-icon-active rounded-(--radius-10)">
            <Icon name={icon} size={20} />
          </span>
        )}
        <Heading className="text-heading-3 grow">{title}</Heading>
        {menu && (
          <button
            type="button"
            className="text-icon-muted"
            aria-label={menu.label}
            onClick={menu.onClick}
          >
            <Icon name="Ellipsis" size={20} />
          </button>
        )}
      </div>
      {children && (
        <div className="text-body-small text-text-muted">{children}</div>
      )}
    </div>
  );
}

export function Toast({
  tone,
  title,
  children,
  dismiss,
}: {
  tone: "success" | "error";
  title: string;
  children?: ReactNode;
  dismiss?: DismissAction;
}) {
  return (
    <div data-ui="toast">
      <div className={tone === "error" ? "text-error" : "text-success"}>
        <Icon
          name={tone === "error" ? "CircleAlert" : "CheckCircle2"}
          size={22}
        />
      </div>
      <div
        className="grow grid gap-0.5"
        role={tone === "error" ? "alert" : "status"}
        aria-atomic="true"
      >
        <strong
          className={
            tone === "error"
              ? "text-label text-error"
              : "text-label text-success"
          }
        >
          {title}
        </strong>
        {children && <div className="text-body-small">{children}</div>}
      </div>
      {dismiss && (
        <button
          type="button"
          className="text-icon-muted"
          aria-label={dismiss.label}
          onClick={dismiss.onClick}
        >
          <Icon name="X" size={18} />
        </button>
      )}
    </div>
  );
}

export function InlineAlert({
  kind,
  message,
  role = "note",
}: {
  kind: "info" | "warning" | "error";
  message: string;
  role?: "note" | "status" | "alert";
}) {
  return (
    <div
      data-ui="inline-alert"
      role={role}
      className={kind === "warning" ? "text-warning-text" : "text-error"}
    >
      <Icon name={kind === "info" ? "Info" : "CircleAlert"} size={16} />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({
  message,
  icon,
  orientation = "vertical",
}: {
  message: string;
  icon?: IconName;
  orientation?: "horizontal" | "vertical";
}) {
  return (
    <div data-ui="empty-state" data-orientation={orientation} role="note">
      {icon && (
        <span className="text-icon">
          <Icon name={icon} />
        </span>
      )}
      <p className="text-body-small text-text-muted">{message}</p>
    </div>
  );
}
