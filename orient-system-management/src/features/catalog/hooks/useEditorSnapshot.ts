import { useLayoutEffect, useState } from "react";
import type { CatalogItem } from "../api/fields";
import type { CatalogWorkflow } from "./useCatalogWorkflow";

// Inspection follows the latest verified data. Editing owns the original
// version until the workflow retires this form, including during a refetch.
export function useEditorSnapshot<T extends CatalogItem>(
  { editor, busy, warning, markStale }: CatalogWorkflow,
  detail?: { current?: T; missing: boolean; stillCurrent: () => boolean },
) {
  const [pinned, setPinned] = useState<T>();
  const current = detail?.current;
  const view = editor?.view;
  if (!view && !pinned && current) setPinned(current);
  const changed = !!current && !!pinned && current.version !== pinned.version;
  useLayoutEffect(() => {
    if (
      !view &&
      !busy &&
      !warning &&
      (changed || detail?.missing) &&
      detail?.stillCurrent()
    )
      markStale();
  }, [view, busy, warning, changed, detail, markStale]);
  return view ? current : pinned;
}
