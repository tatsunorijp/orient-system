import { useId, type MouseEventHandler, type ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

export function SidebarItem({
  href,
  label,
  icon,
  collapsed = false,
  current = false,
  disabled = false,
  onClick,
}: {
  href: string;
  label: string;
  icon: IconName;
  collapsed?: boolean;
  current?: boolean;
  disabled?: boolean;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}) {
  return (
    <a
      data-ui="sidebar"
      className={current ? "text-button-label" : "text-body-small"}
      aria-current={current ? "page" : undefined}
      href={disabled ? undefined : href}
      onClick={disabled ? undefined : onClick}
      role={disabled ? "link" : undefined}
      aria-disabled={disabled || undefined}
      aria-label={collapsed ? label : undefined}
    >
      <Icon name={icon} size={20} />
      {!collapsed && label}
    </a>
  );
}

interface Tab {
  id: string;
  label: string;
  panel: ReactNode;
  disabled?: boolean;
}
export function Tabs({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: Tab[];
  value: string;
  onChange: (id: string) => void;
}) {
  const prefix = useId();
  const enabled = tabs.filter((tab) => !tab.disabled);
  const selected = enabled.find((tab) => tab.id === value) ?? enabled[0];
  return (
    <div data-ui="tabs">
      <div role="tablist" aria-label={label}>
        {tabs.map((tab) => {
          const active = tab === selected;
          return (
            <button
              key={tab.id}
              type="button"
              className="text-label"
              role="tab"
              disabled={tab.disabled}
              id={prefix + "-tab-" + tab.id}
              aria-controls={prefix + "-panel-" + tab.id}
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              onClick={() => onChange(tab.id)}
              onKeyDown={(event) => {
                const index = enabled.indexOf(tab);
                let next: Tab | undefined;
                switch (event.key) {
                  case "Home":
                    next = enabled[0];
                    break;
                  case "End":
                    next = enabled.at(-1);
                    break;
                  case "ArrowRight":
                    next = enabled[(index + 1) % enabled.length];
                    break;
                  case "ArrowLeft":
                    next = enabled.at(index - 1);
                    break;
                  default:
                    return;
                }
                event.preventDefault();
                if (next) {
                  document.getElementById(prefix + "-tab-" + next.id)?.focus();
                  onChange(next.id);
                }
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={prefix + "-panel-" + tab.id}
          aria-labelledby={prefix + "-tab-" + tab.id}
          hidden={tab !== selected}
          tabIndex={0}
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}

export function ExpandableSection({
  label,
  expanded,
  onChange,
  trailing,
  children,
}: {
  label: string;
  expanded: boolean;
  onChange: (expanded: boolean) => void;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <div data-ui="expandable-section">
      <div className="flex flex-wrap items-center gap-3 bg-surface-muted px-5 py-2">
        <button
          type="button"
          className="text-heading-3 flex min-h-10 grow basis-40 items-center gap-3 text-start"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={() => onChange(!expanded)}
        >
          <Icon name={expanded ? "ChevronDown" : "ChevronRight"} size={16} />
          {label}
        </button>
        {trailing != null && (
          <div className="text-caption text-text-muted flex flex-wrap items-center gap-2">
            {trailing}
          </div>
        )}
      </div>
      <div id={id} hidden={!expanded}>
        {children}
      </div>
    </div>
  );
}
