import type { ButtonHTMLAttributes, ReactNode } from "react";

type ActionProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  size?: "small" | "medium" | "large";
};
export function Button({
  variant = "primary",
  size = "medium",
  type = "button",
  children,
  icon,
  ...props
}: ActionProps & {
  variant?: "primary" | "secondary" | "tertiary" | "danger";
  icon?: ReactNode;
}) {
  return (
    <button
      {...props}
      type={type}
      data-ui="button"
      data-size={size}
      data-variant={variant}
    >
      {icon && <span aria-hidden="true">{icon}</span>}
      {children}
    </button>
  );
}
export function IconButton({
  size = "medium",
  type = "button",
  children,
  ...props
}: ActionProps & { "aria-label": string; children: ReactNode }) {
  return (
    <button {...props} type={type} data-ui="icon-button" data-size={size}>
      <span aria-hidden="true">{children}</span>
    </button>
  );
}
