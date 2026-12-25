import { useRef, useState } from "react";
import { Outlet, useHref, useLinkClickHandler, useMatch } from "react-router";
import {
  Icon,
  IconButton,
  SidebarItem,
  type IconName,
} from "../../design-system";
import { copy } from "../copy";
import { dashboard } from "../router/paths";

interface NavigationItem {
  route: string;
  label: string;
  icon: IconName;
}

const navigation: readonly NavigationItem[] = [
  { route: dashboard, label: copy.dashboard, icon: "LayoutGrid" },
];

interface NavigationOptions {
  collapsed?: boolean;
  onNavigate?: () => void;
}

function NavigationLinks(options: NavigationOptions) {
  return navigation.map((item) => (
    <NavigationLink key={item.route} {...item} {...options} />
  ));
}

function NavigationLink({
  route,
  label,
  icon,
  collapsed,
  onNavigate,
}: NavigationItem & NavigationOptions) {
  const handleClick = useLinkClickHandler(route);
  const href = useHref(route);
  const match = useMatch(route);
  return (
    <SidebarItem
      label={label}
      icon={icon}
      href={href}
      current={!!match}
      collapsed={collapsed}
      onClick={(event) => {
        handleClick(event);
        if (event.defaultPrevented) onNavigate?.();
      }}
    />
  );
}

function MobileNavigation() {
  const [open, setOpen] = useState(false);
  const header = useRef<HTMLElement>(null);

  function close() {
    setOpen(false);
    header.current?.querySelector("button")?.focus();
  }

  return (
    <header
      ref={header}
      className="border-b border-border bg-surface p-4 md:hidden"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") close();
      }}
    >
      <div className="flex items-center gap-3">
        <IconButton
          aria-label={open ? copy.close : copy.open}
          aria-expanded={open}
          aria-controls="mobile-navigation"
          onClick={() => setOpen(!open)}
        >
          <Icon name={open ? "X" : "Menu"} />
        </IconButton>
        <span className="text-label">{copy.manager}</span>
      </div>
      <nav
        hidden={!open}
        id="mobile-navigation"
        aria-label={copy.navigation}
        className="mt-3"
      >
        <NavigationLinks onNavigate={close} />
      </nav>
    </header>
  );
}

export function ProtectedLayout() {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <div className="min-h-dvh md:flex">
      <aside className="hidden shrink-0 border-r border-border bg-surface p-4 md:block">
        <div className="mb-6 flex items-center justify-between gap-2">
          {!collapsed && <span className="text-label">{copy.manager}</span>}
          <IconButton
            aria-label={collapsed ? copy.expand : copy.collapse}
            aria-expanded={!collapsed}
            aria-controls="sidebar-navigation"
            onClick={() => setCollapsed(!collapsed)}
          >
            <Icon name="PanelLeft" />
          </IconButton>
        </div>
        <nav
          id="sidebar-navigation"
          aria-label={copy.navigation}
          className={collapsed ? undefined : "w-[212px]"}
        >
          <NavigationLinks collapsed={collapsed} />
        </nav>
      </aside>
      <MobileNavigation />
      <main className="min-w-0 flex-1 p-6 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
