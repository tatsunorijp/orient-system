import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
} from "react";
import { Icon } from "./Icon";

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  id?: string;
  name?: string;
  label: string;
  options: readonly SelectOption[];
  value: string | null;
  onValueChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
  supportingText?: string;
  error?: string;
  ref?: Ref<HTMLButtonElement>;
}

// The native popover stays inside its dialog in the DOM, above clipping ancestors.
function positionPopup(trigger: HTMLElement, popup: HTMLElement) {
  const rect = trigger.getBoundingClientRect();
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const left = viewport?.offsetLeft ?? 0;
  const width = viewport?.width ?? document.documentElement.clientWidth;
  const height = viewport?.height ?? window.innerHeight;
  const style = getComputedStyle(popup);
  const gap = parseFloat(style.getPropertyValue("--space-6"));
  const extra =
    parseFloat(style.getPropertyValue("--select-popup-extra-width")) || 0;
  const popupWidth = Math.min(width, rect.width + extra);
  popup.style.width = popupWidth + "px";
  popup.style.left =
    Math.max(left, Math.min(rect.left, left + width - popupWidth)) + "px";
  const below = top + height - rect.bottom - gap;
  const above = rect.top - top - gap;
  const naturalHeight =
    popup.scrollHeight + popup.offsetHeight - popup.clientHeight;
  const preferred = Math.min(
    naturalHeight,
    parseFloat(style.getPropertyValue("--select-max-height")),
  );
  const flip = below < preferred && above > below;
  popup.style.maxHeight =
    Math.max(0, Math.min(preferred, flip ? above : below)) + "px";
  popup.style.top =
    (flip ? rect.top - gap - popup.offsetHeight : rect.bottom + gap) + "px";
}

export function Select({
  id,
  name,
  label,
  options,
  value,
  onValueChange,
  placeholder,
  required,
  disabled,
  supportingText,
  error,
  ref,
}: SelectProps) {
  const uniqueId = useId();
  const triggerId = id ?? uniqueId;
  const listId = uniqueId + "-list";
  const message = error || supportingText;
  const selected = options.find((option) => option.value === value);
  const enabled = options.filter((option) => !option.disabled);
  const unavailable = disabled || enabled.length === 0;
  const [activeValue, setActiveValue] = useState<string | null>(null);
  // Discard an open session if the control becomes unavailable during a form update.
  if (unavailable && activeValue !== null) setActiveValue(null);
  const open = activeValue !== null && !unavailable;
  const active =
    enabled.find((option) => option.value === activeValue) ?? enabled[0];
  const popup = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const optionId = (index: number) => listId + "-" + index;
  const activeId =
    open && active ? optionId(options.indexOf(active)) : undefined;

  function close() {
    setActiveValue(null);
    search.current.text = "";
  }

  function show(fromEnd = false) {
    if (unavailable) return;
    const initial =
      selected && !selected.disabled ? selected : enabled.at(fromEnd ? -1 : 0);
    if (initial) setActiveValue(initial.value);
  }

  function commit(option: SelectOption) {
    if (!open || option.disabled) return;
    const trigger = document.getElementById(triggerId);
    close();
    trigger?.focus({ preventScroll: true });
    if (option.value !== value) onValueChange(option.value);
  }

  useLayoutEffect(() => {
    const list = popup.current;
    const trigger = document.getElementById(triggerId);
    if (!open || !list || !trigger) return;
    if (typeof list.showPopover === "function") {
      list.popover = "manual";
      list.showPopover();
    }
    const place = () => positionPopup(trigger, list);
    place();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(trigger);
    const viewport = window.visualViewport;
    const outside = (event: PointerEvent) => {
      const path = event.composedPath();
      if (!path.includes(list) && !path.includes(trigger)) close();
    };
    function scroll(event: Event) {
      if (event.target !== list) place();
    }
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("scroll", scroll, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer?.disconnect();
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("scroll", scroll, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
      list.hidePopover?.();
    };
  }, [open, triggerId]);

  useLayoutEffect(() => {
    if (!activeId) return;
    const list = popup.current;
    const row = document.getElementById(activeId);
    if (!list || !row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (
      row.offsetTop + row.offsetHeight >
      list.scrollTop + list.clientHeight
    )
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
  }, [activeId]);

  function handleKey(event: KeyboardEvent<HTMLButtonElement>) {
    if (unavailable || event.nativeEvent.isComposing) return;
    const key = event.key;
    if (key === "Tab") {
      close();
      return;
    }
    if (key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (event.repeat) return;
      if (open && active) commit(active);
      else show();
      return;
    }
    if (
      key === "ArrowDown" ||
      key === "ArrowUp" ||
      key === "Home" ||
      key === "End"
    ) {
      event.preventDefault();
      search.current.text = "";
      const backwards = key === "ArrowUp";
      if (!open && (backwards || key === "ArrowDown")) {
        show(backwards);
        return;
      }
      let index = active ? enabled.indexOf(active) : 0;
      if (key === "Home") index = 0;
      else if (key === "End") index = enabled.length - 1;
      else
        index =
          (index + (backwards ? -1 : 1) + enabled.length) % enabled.length;
      const next = enabled[index];
      if (next) setActiveValue(next.value);
      return;
    }
    if (key.length !== 1 || event.ctrlKey || event.metaKey || event.altKey)
      return;
    event.preventDefault();
    const character = key.toLocaleLowerCase();
    const previous =
      event.timeStamp - search.current.time < 600 ? search.current.text : "";
    const text = previous === character ? character : previous + character;
    search.current = { text, time: event.timeStamp };
    const start =
      text.length === 1 && open && active ? enabled.indexOf(active) + 1 : 0;
    const candidates = [...enabled.slice(start), ...enabled.slice(0, start)];
    const findPrefix = (prefix: string) =>
      candidates.find((option) =>
        option.label.toLocaleLowerCase().startsWith(prefix),
      );
    let match = findPrefix(text);
    if (!match && previous) {
      search.current.text = character;
      match = findPrefix(character);
    }
    if (match) setActiveValue(match.value);
  }

  return (
    <div data-ui="select">
      <label
        id={uniqueId + "-label"}
        className="text-label"
        htmlFor={triggerId}
      >
        {label}
        {required && (
          <span aria-hidden="true" className="text-error ms-1">
            *
          </span>
        )}
      </label>
      <button
        ref={ref}
        id={triggerId}
        role="combobox"
        type="button"
        className="text-body-small"
        disabled={unavailable}
        aria-labelledby={uniqueId + "-label"}
        aria-required={required}
        aria-invalid={!!error}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={activeId}
        aria-describedby={message ? uniqueId + "-message" : undefined}
        onKeyDown={handleKey}
        onClick={(event) => {
          event.currentTarget.focus();
          if (open) close();
          else show();
        }}
        onBlur={close}
      >
        <span className="truncate grow" data-placeholder={!selected}>
          {selected?.label ?? placeholder}
        </span>
        {error && (
          <span className="text-error">
            <Icon name="CircleAlert" size={18} />
          </span>
        )}
        <span className="text-icon-muted">
          <Icon name={open ? "ChevronUp" : "ChevronDown"} size={18} />
        </span>
      </button>
      {open && (
        <div
          ref={popup}
          role="listbox"
          id={listId}
          aria-labelledby={uniqueId + "-label"}
          tabIndex={-1}
          onMouseDown={(event) => event.preventDefault()}
        >
          {options.map((option, index) => (
            <div
              key={option.value}
              id={optionId(index)}
              className={selected === option ? "text-label" : "text-body-small"}
              role="option"
              aria-selected={selected === option}
              aria-disabled={option.disabled}
              data-active={active === option}
              onClick={() => commit(option)}
            >
              <span>{option.label}</span>
              {selected === option && <Icon name="Check" size={18} />}
            </div>
          ))}
        </div>
      )}
      {message && (
        <span
          id={uniqueId + "-message"}
          className={
            error ? "text-caption text-error" : "text-caption text-text-muted"
          }
        >
          {message}
        </span>
      )}
      {name && selected && (
        <input
          type="hidden"
          name={name}
          value={selected.value}
          disabled={unavailable || selected.disabled}
        />
      )}
    </div>
  );
}
