import { Icon, type IconName } from "./Icon";
import { useId, type ComponentPropsWithoutRef } from "react";

type InputProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "size">;

export function TextField({
  label,
  icon,
  hint,
  error,
  id,
  type = "text",
  "aria-describedby": description,
  ...props
}: InputProps & {
  label: string;
  icon?: IconName;
  hint?: string;
  error?: string;
  type?: "text" | "email" | "search" | "tel" | "url";
}) {
  const generated = useId();
  const fieldId = id ?? generated;
  const message = error || hint;
  const messageId = fieldId + "-message";
  return (
    <div data-ui="field">
      <label className="text-label" htmlFor={fieldId}>
        {label}
      </label>
      <div className="relative">
        {icon && (
          <span className="absolute start-3 top-1/2 -translate-y-1/2 text-icon-muted pointer-events-none">
            <Icon name={icon} size={18} />
          </span>
        )}
        <input
          {...props}
          data-icon={!!icon}
          id={fieldId}
          type={type}
          className="text-body-small"
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={
            [description, message && messageId].filter(Boolean).join(" ") ||
            undefined
          }
        />
        {error && (
          <span className="absolute end-3 top-1/2 -translate-y-1/2 text-error pointer-events-none">
            <Icon name="CircleAlert" size={18} />
          </span>
        )}
      </div>
      {message && (
        <span className="text-caption" id={messageId} data-error={!!error}>
          {message}
        </span>
      )}
    </div>
  );
}

export function Switch({
  label,
  size = "medium",
  ...props
}: InputProps & { label: string; size?: "small" | "medium" }) {
  return (
    <label data-ui="switch" data-size={size} className="text-body-small">
      <input {...props} type="checkbox" role="switch" />
      {label}
    </label>
  );
}

export function Checkbox({
  label,
  mixed = false,
  ...props
}: InputProps & { label: string; mixed?: boolean }) {
  return (
    <label data-ui="checkbox" className="text-body-small">
      <input
        {...props}
        type="checkbox"
        ref={(element) => {
          if (element) element.indeterminate = mixed;
        }}
      />
      <span aria-hidden="true">
        <Icon name="Check" size={15} />
      </span>
      {label}
    </label>
  );
}
