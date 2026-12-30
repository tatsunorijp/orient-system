import { useRef, useState } from "react";
import { Outlet, useHref, useLinkClickHandler, useMatch } from "react-router";
import {
  Avatar,
  Icon,
  IconButton,
  Separator,
  SidebarItem,
} from "../../design-system";
import { authCopy, roles } from "../../features/auth";
import { catalogCopy } from "../../features/catalog";
import { copy } from "../copy";
import { account, dashboard, products } from "../router/paths";
import { useVerifiedSession } from "../router/SessionGuard";
import { Brand } from "./Brand";

interface NavigationOptions {
  collapsed?: boolean;
  onNavigate?: () => void;
}

function useNavigationLink(route: string, onNavigate?: () => void) {
  const handleClick = useLinkClickHandler<HTMLAnchorElement>(route);
  return {
    href: useHref(route),
    current: !!useMatch(route),
    onClick(event: React.MouseEvent<HTMLAnchorElement>) {
      handleClick(event);
      if (event.defaultPrevented) onNavigate?.();
    },
  };
}

function NavigationLinks({ collapsed, onNavigate }: NavigationOptions) {
  const {
    session: { user },
  } = useVerifiedSession();
  const home = useNavigationLink(dashboard, onNavigate);
  const catalog = useNavigationLink(products, onNavigate);
  const profile = useNavigationLink(account, onNavigate);
  return (
    <>
      <div className="grid gap-(--space-6)">
        {!collapsed && (
          <span className="text-overline text-text-muted uppercase px-3 py-2">
            {copy.menu}
          </span>
        )}
        <SidebarItem
          {...home}
          label={copy.dashboard}
          icon="LayoutGrid"
          collapsed={collapsed}
        />
        <SidebarItem
          {...catalog}
          label={catalogCopy.products}
          icon="Package"
          collapsed={collapsed}
        />
      </div>
      <div className="mt-auto grid gap-6">
        <Separator />
        <a
          href={profile.href}
          onClick={profile.onClick}
          aria-label={authCopy.account}
          aria-description={user.name + ", " + roles[user.role]}
          aria-current={profile.current ? "page" : undefined}
          title={authCopy.account}
          className={
            "flex min-w-0 items-center gap-3 rounded-(--radius-10) hover:bg-surface-muted aria-[current=page]:bg-selection focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus " +
            (collapsed ? "justify-center" : "px-2")
          }
        >
          <Avatar name={user.name} />
          {!collapsed && (
            <span className="grid min-w-0 gap-0.5">
              <span className="text-label truncate">{user.name}</span>
              <span className="text-caption text-text-muted">
                {roles[user.role]}
              </span>
            </span>
          )}
        </a>
      </div>
    </>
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
      <nav hidden={!open} id="mobile-navigation" aria-label={copy.navigation}>
        <div className="mt-3 grid grid-cols-1 gap-6">
          <NavigationLinks onNavigate={close} />
        </div>
      </nav>
    </header>
  );
}

export function ProtectedLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const session = useVerifiedSession();
  return (
    <div className="min-h-dvh md:flex">
      <aside
        className={
          "hidden shrink-0 border-r border-border bg-surface px-4 py-6 md:sticky md:top-0 md:flex md:h-dvh md:flex-col md:gap-6 md:overflow-y-auto " +
          (collapsed ? "w-[77px]" : "w-[249px]")
        }
      >
        <div className="flex min-h-11 items-center gap-2 justify-between">
          {!collapsed && <Brand compact />}
          <IconButton
            size="small"
            className={"shrink-0" + (collapsed ? " mx-auto" : "")}
            aria-label={collapsed ? copy.expand : copy.collapse}
            aria-expanded={!collapsed}
            aria-controls="sidebar-navigation"
            onClick={() => setCollapsed(!collapsed)}
          >
            <Icon name="PanelLeft" size={16} />
          </IconButton>
        </div>
        <nav
          id="sidebar-navigation"
          aria-label={copy.navigation}
          className="flex grow flex-col gap-6"
        >
          <NavigationLinks collapsed={collapsed} />
        </nav>
      </aside>
      <MobileNavigation />
      <main className="min-w-0 flex-1 p-4 sm:p-6 md:py-8 lg:px-12">
        <Outlet context={session} />
      </main>
    </div>
  );
}
