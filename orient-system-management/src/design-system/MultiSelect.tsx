import { useId, useRef, useState, useEffect } from "react";
import { Icon } from "./Icon";
import { Checkbox } from "./Fields";

interface Option {
  value: string;
  label: string;
  disabled?: boolean;
}
interface MultiSelectProps {
  label: string;
  placeholder: string;
  options: Option[];
  value: string[];
  onChange: (value: string[]) => void;
  removeLabel: (label: string) => string;
  disabled?: boolean;
  error?: string;
}

export function MultiSelect({
  label,
  placeholder,
  options,
  value,
  onChange,
  removeLabel,
  disabled,
  error,
}: MultiSelectProps) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const open = expanded && !disabled;
  const selected = options.filter((option) => value.includes(option.value));
  function toggle(item: string) {
    onChange(
      value.includes(item)
        ? value.filter((entry) => entry !== item)
        : [...value, item],
    );
  }
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !container.current?.contains(event.target)
      )
        setExpanded(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  return (
    <div
      data-ui="multi"
      ref={container}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setExpanded(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setExpanded(false);
          trigger.current?.focus();
        }
      }}
    >
      <span id={id} className="text-label">
        {label}
      </span>
      <div className="selection" data-invalid={!!error}>
        {selected.map((option) => (
          <span key={option.value} className="chip text-caption-strong">
            {option.label}
            <button
              type="button"
              disabled={disabled || option.disabled}
              aria-label={removeLabel(option.label)}
              onClick={() => {
                trigger.current?.focus();
                toggle(option.value);
              }}
            >
              <Icon name="X" size={14} />
            </button>
          </span>
        ))}
        <button
          type="button"
          ref={trigger}
          disabled={disabled}
          aria-expanded={open}
          aria-labelledby={id}
          aria-controls={open ? id + "-options" : undefined}
          aria-invalid={!!error}
          aria-describedby={id + "-summary"}
          onClick={() => setExpanded(!open)}
          className="text-body-small"
        >
          {!selected.length && placeholder}
          <Icon name={open ? "ChevronUp" : "ChevronDown"} size={18} />
        </button>
      </div>
      <span hidden id={id + "-summary"}>
        {selected.map((option) => option.label).join(", ") || placeholder}{" "}
        {error}
      </span>
      {open && (
        <div
          className="options"
          role="group"
          id={id + "-options"}
          aria-labelledby={id}
        >
          {options.map((option) => (
            <Checkbox
              key={option.value}
              label={option.label}
              checked={value.includes(option.value)}
              disabled={option.disabled}
              onChange={() => toggle(option.value)}
            />
          ))}
        </div>
      )}
      {error && <span className="text-caption text-error">{error}</span>}
    </div>
  );
}
