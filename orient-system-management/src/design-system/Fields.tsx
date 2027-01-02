import { IconButton } from "./Actions";
import { Icon, type IconName } from "./Icon";
import {
  useId,
  useState,
  useRef,
  type ComponentPropsWithoutRef,
  type ComponentPropsWithRef,
  type ReactNode,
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

interface FieldProps {
  label: string;
  id?: string;
  hint?: string;
  error?: string;
  "aria-describedby"?: string;
}

function Field({
  label,
  id,
  hint,
  error,
  "aria-describedby": description,
  children,
}: FieldProps & {
  children: (control: { id: string; "aria-describedby"?: string }) => ReactNode;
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
      {children({
        id: fieldId,
        "aria-describedby":
          [description, message && messageId].filter(Boolean).join(" ") ||
          undefined,
      })}
      {message && (
        <span className="text-caption" id={messageId} data-error={!!error}>
          {message}
        </span>
      )}
    </div>
  );
}

type TextFieldProps = InputProps &
  FieldProps &
  TextFieldType & {
    icon?: IconName;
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
  const isPassword = type === "password";
  const [revealed, setRevealed] = useState(false);
  if (revealed && (!isPassword || props.disabled)) setRevealed(false);

  return (
    <Field
      label={label}
      id={id}
      hint={hint}
      error={error}
      aria-describedby={description}
    >
      {(control) => (
        <div
          className="relative min-w-0"
          data-password={isPassword || undefined}
        >
          {icon && (
            <span className="absolute start-3 top-1/2 -translate-y-1/2 text-icon-muted pointer-events-none">
              <Icon name={icon} size={18} />
            </span>
          )}
          <input
            {...props}
            ref={ref}
            data-icon={!!icon}
            {...control}
            data-text-control=""
            type={revealed ? "text" : type}
            className={
              className ? "text-body-small " + className : "text-body-small"
            }
            aria-invalid={error ? true : props["aria-invalid"]}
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
      )}
    </Field>
  );
}

export function TextArea({
  label,
  id,
  hint,
  error,
  "aria-describedby": description,
  className,
  ...props
}: FieldProps & ComponentPropsWithRef<"textarea">) {
  return (
    <Field
      label={label}
      id={id}
      hint={hint}
      error={error}
      aria-describedby={description}
    >
      {(control) => (
        <div className="relative min-w-0">
          <textarea
            {...props}
            {...control}
            data-text-control=""
            className={
              className ? "text-body-small " + className : "text-body-small"
            }
            aria-invalid={error ? true : props["aria-invalid"]}
          />
          {error && (
            <span className="pointer-events-none absolute end-3 top-2.5 text-error">
              <Icon name="CircleAlert" size={18} />
            </span>
          )}
        </div>
      )}
    </Field>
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

interface ImageUploadFieldProps extends FieldProps {
  selectLabel: string;
  removeLabel: string;
  accept?: string;
  disabled?: boolean;
  hasImage?: boolean;
  preview?: { src: string; alt: string };
  onSelect: (file: File) => void;
  onRemove: () => void;
}

export function ImageUploadField({
  selectLabel,
  removeLabel,
  accept,
  disabled,
  hasImage,
  preview,
  onSelect,
  onRemove,
  ...field
}: ImageUploadFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <Field {...field}>
      {(control) => (
        <div data-ui="image-upload" className="flex items-center gap-3">
          <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-(--radius-10) bg-surface-muted text-icon-muted">
            {preview ? (
              <img
                key={preview.src}
                className="size-full object-cover"
                src={preview.src}
                alt={preview.alt}
              />
            ) : (
              <Icon name="Image" size={20} />
            )}
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <label
              data-ui="button"
              data-size="small"
              data-variant="secondary"
              htmlFor={control.id}
            >
              <Icon name="Upload" size={16} />
              {selectLabel}
              <input
                {...control}
                ref={input}
                type="file"
                accept={accept}
                disabled={disabled}
                aria-invalid={field.error ? true : undefined}
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  if (!file) return;
                  event.currentTarget.value = "";
                  onSelect(file);
                }}
              />
            </label>
            {(preview || hasImage) && (
              <IconButton
                aria-label={removeLabel}
                size="small"
                disabled={disabled}
                onClick={() => {
                  input.current?.focus();
                  onRemove();
                }}
              >
                <Icon name="X" size={16} />
              </IconButton>
            )}
          </div>
        </div>
      )}
    </Field>
  );
}
