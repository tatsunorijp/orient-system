import {
  useLayoutEffect,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { ExpandableSection, Icon, IconButton } from "../../../design-system";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";
import type { Group, Move } from "../menu";
import { menuCopy as copy } from "../menuCopy";
import { MenuItem } from "./MenuItem";

type Item = Omit<Move, "to"> & { name: string; index: number; total: number };
type Props = { workflow: CatalogWorkflow; groups: readonly Group[] };

export function MenuOrder({ workflow, groups }: Props) {
  const [closed, setClosed] = useState(new Set<string | null>());
  const [announcement, announce] = useState("");
  const focus = useRef<HTMLElement | null>(null);
  const drag = useRef<(Item & { grip: HTMLElement }) | null>(null);
  const target = useRef<HTMLElement | null>(null);
  const disabled =
    workflow.busy ||
    workflow.viewOnly ||
    !workflow.menu.current ||
    workflow.loading;
  useLayoutEffect(() => {
    focus.current?.focus();
    focus.current = null;
  }, [groups]);
  function move(item: Item, to: number, button: HTMLElement) {
    if (disabled || to < 0 || to >= item.total || item.index === to) return;
    if (!workflow.move({ id: item.id, group: item.group, to })) return;
    focus.current = button;
    announce(copy.position(item.name, to + 1, item.total));
  }
  function clear() {
    if (target.current) delete target.current.dataset.drop;
    target.current = null;
  }
  function dropProps(item: Item) {
    function eligible(event: DragEvent) {
      const source = drag.current;
      if (
        !source ||
        disabled ||
        source.group !== item.group ||
        source.id === item.id
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      return source;
    }
    return {
      onDragOver(event: DragEvent<HTMLElement>) {
        const source = eligible(event);
        if (!source) return;
        clear();
        target.current = event.currentTarget;
        target.current.dataset.drop =
          item.index < source.index ? "before" : "after";
        event.dataTransfer.dropEffect = "move";
      },
      onDragLeave(event: DragEvent<HTMLElement>) {
        if (target.current === event.currentTarget) clear();
      },
      onDrop(event: DragEvent<HTMLElement>) {
        const source = eligible(event);
        if (!source) return;
        move(source, item.index, source.grip);
        clear();
        drag.current = null;
      },
    };
  }
  function grip(item: Item) {
    return (
      <IconButton
        className="menu-grip"
        size="small"
        draggable={!disabled}
        disabled={disabled}
        aria-label={copy.grip + " " + item.name}
        onKeyDown={(event) => {
          if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            move(
              item,
              item.index + (event.key === "ArrowUp" ? -1 : 1),
              event.currentTarget,
            );
          }
        }}
        onDragStart={(event) => {
          drag.current = { ...item, grip: event.currentTarget };
          event.currentTarget.dataset.moving = "";
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", "");
        }}
        onDragEnd={(event) => {
          delete event.currentTarget.dataset.moving;
          drag.current = null;
          clear();
        }}
      >
        <Icon name="GripVertical" size={20} />
      </IconButton>
    );
  }
  function actions(item: Item): ReactNode {
    return (
      <div className="flex gap-2">
        {([-1, 1] as const).map((step) => {
          const to = item.index + step;
          return (
            <IconButton
              key={step}
              size="small"
              aria-label={(step < 0 ? copy.up : copy.down) + " " + item.name}
              disabled={disabled || to < 0 || to >= item.total}
              onClick={(event) => {
                const handle = event.currentTarget
                  .closest("[data-sort]")
                  ?.querySelector<HTMLElement>(".menu-grip");
                if (handle) move(item, to, handle);
              }}
            >
              <Icon name={step < 0 ? "ChevronUp" : "ChevronDown"} size={16} />
            </IconButton>
          );
        })}
      </div>
    );
  }
  const total = groups.length - Number(groups.at(-1)?.id === null);
  return (
    <div className="menu-groups">
      <div className="sr-only" role="status" aria-live="polite">
        {announcement}
      </div>
      {groups.map(({ id, name, rows }, index) => {
        const category = id === null ? undefined : { id, name, index, total };
        return (
          <section
            key={id ?? "uncategorized"}
            data-sort={category ? "category" : "fixed"}
            {...(category && dropProps(category))}
          >
            <ExpandableSection
              label={name}
              expanded={!closed.has(id)}
              onChange={(open) => {
                const next = new Set(closed);
                if (open) next.delete(id);
                else next.add(id);
                setClosed(next);
              }}
              trailing={
                <>
                  {category && grip(category)}
                  <span>{copy.count(rows.length)}</span>
                  {category && actions(category)}
                </>
              }
            >
              {!closed.has(id) &&
                rows.map((row, index) => {
                  const item = {
                    id: row.id,
                    group: id,
                    name: workflow.menu.names.get(row.id) ?? row.name,
                    index,
                    total: rows.length,
                  };
                  return (
                    <div
                      className="menu-sort-row"
                      key={row.id}
                      data-sort="product"
                      {...dropProps(item)}
                    >
                      {grip(item)}
                      <MenuItem row={row} />
                      {actions(item)}
                    </div>
                  );
                })}
              {!rows.length && <p className="menu-empty">{copy.emptyGroup}</p>}
            </ExpandableSection>
          </section>
        );
      })}
    </div>
  );
}
