import { useEffect, useMemo, useState } from "react";
import { useMenu } from "../queries/catalog";
import {
  groupMenu,
  menuNames,
  orderFor,
  sameOrder,
  visibleGroups,
  type Group,
  type MenuFilters,
} from "../menu";
import { normalizedName, validName } from "../api/fields";

export type OrderDraft = {
  readonly original: ReturnType<typeof orderFor>;
  readonly groups: readonly Group[];
};

export function useMenuView(active: boolean, draft?: OrderDraft) {
  const menu = useMenu(active);
  const data = menu.query.data;
  const groups = useMemo(() => (data ? groupMenu(data) : []), [data]);
  const names = useMemo(() => menuNames(groups), [groups]);
  const choices = useMemo(
    () =>
      (data?.categories ?? [])
        .map(({ id, name }) => ({ value: id, label: name }))
        .sort(
          (a, b) =>
            normalizedName(a.label).localeCompare(
              normalizedName(b.label),
              "es",
            ) || a.value.localeCompare(b.value),
        ),
    [data],
  );
  const [input, setInput] = useState("");
  const [filters, setFilters] = useState<MenuFilters>({
    category: "",
    status: "",
    q: "",
  });
  const trimmed = input.trim();
  const invalid = !!trimmed && !validName(trimmed);
  useEffect(() => {
    if (!active || draft || !trimmed || invalid || trimmed === filters.q)
      return;
    const timer = window.setTimeout(
      () => setFilters((previous) => ({ ...previous, q: trimmed })),
      500,
    );
    return () => window.clearTimeout(timer);
  }, [active, draft, trimmed, invalid, filters.q]);
  const [expansion, setExpansion] = useState(new Map<string | null, boolean>());
  const [previous, setPrevious] = useState<readonly Group[]>();
  if (menu.current && previous !== groups && !draft) {
    setPrevious(groups);
    const first = groups.find((group) => group.rows.length);
    setExpansion(
      new Map(
        groups.map((group) => [
          group.id,
          expansion.get(group.id) ?? (!group.rows.length || group === first),
        ]),
      ),
    );
    if (
      filters.category &&
      filters.category !== "uncategorized" &&
      !choices.some((c) => c.value === filters.category)
    )
      setFilters({ ...filters, category: "" });
  }
  const displayed = useMemo(
    () => (active && !draft && !invalid ? visibleGroups(groups, filters) : []),
    [active, draft, invalid, groups, filters],
  );
  const revision = menu.current?.orderVersion;
  const order = useMemo(
    () => (revision === undefined ? undefined : orderFor(revision, groups)),
    [revision, groups],
  );
  const proposed =
    draft && orderFor(draft.original.expectedOrderVersion, draft.groups);
  return {
    ...menu,
    groups,
    displayed,
    names,
    visibleRow(id: string) {
      return displayed.some(
        (group) =>
          expansion.get(group.id) && group.rows.some((row) => row.id === id),
      );
    },
    choices,
    filters,
    input,
    invalid,
    order,
    proposed,
    drift: !!(draft && order && !sameOrder(draft.original, order)),
    dirty: !!(draft && proposed && !sameOrder(draft.original, proposed)),
    expansion,
    expand(id: string | null, open: boolean) {
      setExpansion((old) => new Map(old).set(id, open));
    },
    filter(change: Partial<MenuFilters>) {
      setFilters((old) => ({ ...old, ...change }));
    },
    search(text: string) {
      setInput(text);
      if (!text.trim()) setFilters((old) => ({ ...old, q: "" }));
    },
  };
}

// BrowserRouter has no data-router blocker. Cover ordinary in-app links and
// document exits without intercepting Auth redirects or blocking logout.
export function useOrderExitWarning(dirty: boolean, message: string) {
  useEffect(() => {
    if (!dirty) return;
    function leaving(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function navigate(event: MouseEvent) {
      if (
        event.button ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest("a");
      if (link?.href && !link.target && !window.confirm(message)) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    window.addEventListener("beforeunload", leaving);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      document.removeEventListener("click", navigate, true);
    };
  }, [dirty, message]);
}
