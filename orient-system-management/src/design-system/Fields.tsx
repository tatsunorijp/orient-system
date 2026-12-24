import { Icon, type IconName } from "./Icon";
import {
  useId,
  useState,
  type ComponentPropsWithoutRef,
  type Ref,
} from "react";

type InputProps = Omit<ComponentPropsWithoutRef<"input">, "type" | "size">;

type TextFieldType =
  | {
      type: "password";
      showPasswordLabel: string;
      hidePasswordLabel: string;
    }
  | {
      type?: "text" | "email" | "search" | "tel" | "url";
      showPasswordLabel?: never;
      hidePasswordLabel?: never;
    };

type TextFieldProps = InputProps &
  TextFieldType & {
    label: string;
    icon?: IconName;
    hint?: string;
    error?: string;
    ref?: Ref<HTMLInputElement>;
  };

export function TextField({
  label,
  icon,
  hint,
  error,
  id,
  type = "text",
  showPasswordLabel,
  hidePasswordLabel,
  ref,
  className,
  "aria-describedby": description,
  ...props
}: TextFieldProps) {
  const generated = useId();
  const fieldId = id ?? generated;
  const message = error || hint;
  const messageId = fieldId + "-message";
  const isPassword = type === "password";
  const [revealed, setRevealed] = useState(false);
  if (revealed && (!isPassword || props.disabled)) setRevealed(false);

  return (
    <div data-ui="field">
      <label className="text-label" htmlFor={fieldId}>
        {label}
      </label>
      <div className="relative min-w-0" data-password={isPassword || undefined}>
        {icon && (
          <span className="absolute start-3 top-1/2 -translate-y-1/2 text-icon-muted pointer-events-none">
            <Icon name={icon} size={18} />
          </span>
        )}
        <input
          {...props}
          ref={ref}
          data-icon={!!icon}
          id={fieldId}
          type={revealed ? "text" : type}
          className={
            className ? "text-body-small " + className : "text-body-small"
          }
          aria-invalid={error ? true : props["aria-invalid"]}
          aria-describedby={
            [description, message && messageId].filter(Boolean).join(" ") ||
            undefined
          }
        />
        {(error || isPassword) && (
          <div className="pointer-events-none absolute inset-y-0 end-3 flex items-center gap-2">
            {error && (
              <span className="text-error">
                <Icon name="CircleAlert" size={18} />
              </span>
            )}
            {isPassword && (
              <button
                type="button"
                aria-label={revealed ? hidePasswordLabel : showPasswordLabel}
                disabled={props.disabled}
                className="pointer-events-auto grid h-full place-items-center text-icon-muted rounded-(--radius-10) focus-visible:-outline-offset-4"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setRevealed(!revealed)}
              >
                <Icon name={revealed ? "EyeOff" : "Eye"} size={18} />
              </button>
            )}
          </div>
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
