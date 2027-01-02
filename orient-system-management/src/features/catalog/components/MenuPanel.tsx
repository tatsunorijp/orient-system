import { useLayoutEffect, useRef } from "react";
import {
  Button,
  EmptyState,
  ExpandableSection,
  Icon,
  InlineAlert,
  Select,
  TextField,
} from "../../../design-system";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";
import { menuCopy as copy } from "../menuCopy";
import { catalogCopy as common } from "../copy";
import { productCopy as product } from "../productCopy";
import { Availability, ProductAction, SalePrice, Stock } from "./ProductCells";
import { MenuItem } from "./MenuItem";
import { MenuOrder } from "./MenuOrder";

type Props = { workflow: CatalogWorkflow; canWrite: boolean };
function Toolbar({ workflow, canWrite }: Props) {
  const { menu, draft } = workflow;
  const { filters } = menu;
  const ordering = !!draft;
  const toolbar = useRef<HTMLDivElement>(null);
  const last = useRef(ordering);
  useLayoutEffect(() => {
    if (last.current === ordering || workflow.loading) return;
    last.current = ordering;
    toolbar.current
      ?.querySelector<HTMLElement>("[data-order-action]:enabled, input")
      ?.focus();
  }, [ordering, workflow.loading]);
  const disabled =
    workflow.loading || workflow.busy || !menu.current || workflow.viewOnly;
  return (
    <div
      className="product-toolbar menu-toolbar flex flex-wrap items-start gap-3"
      ref={toolbar}
    >
      {ordering ? (
        <>
          <Button
            data-order-action=""
            disabled={disabled}
            onClick={workflow.saveOrder}
          >
            {copy.finish}
          </Button>
          <Button
            variant="secondary"
            disabled={workflow.busy || workflow.loading || workflow.repair}
            onClick={workflow.cancelOrder}
          >
            {common.cancel}
          </Button>
        </>
      ) : (
        <>
          <div className="min-w-0 flex-[1_1_210px] sm:max-w-[300px]">
            <TextField
              ref={(node) => workflow.searchRef(node)}
              label={product.search}
              type="search"
              placeholder={product.search + "…"}
              icon="Search"
              value={menu.input}
              error={menu.invalid ? product.searchError : undefined}
              onChange={(event) => menu.search(event.target.value)}
            />
          </div>
          <div className="min-w-0 flex-[1_1_165px] sm:max-w-[180px]">
            <Select
              label={product.categoryFilter}
              value={filters.category}
              disabled={!menu.current}
              options={[
                { value: "", label: product.allCategories },
                ...menu.choices,
                { value: "uncategorized", label: product.uncategorized },
              ]}
              onValueChange={(category) => menu.filter({ category })}
            />
          </div>
          <div className="min-w-0 flex-[1_1_165px] sm:max-w-[180px]">
            <Select
              label={product.statusFilter}
              value={filters.status}
              disabled={!menu.current}
              options={[
                { value: "", label: product.allStatuses },
                { value: "available", label: product.available },
                { value: "unavailable", label: product.unavailable },
                { value: "out_of_stock", label: product.statuses.out_of_stock },
              ]}
              onValueChange={(status) => menu.filter({ status })}
            />
          </div>
          {canWrite && (
            <>
              <Button
                variant="secondary"
                data-order-action=""
                className="ms-auto"
                icon={<Icon name="ArrowUpDown" size={20} />}
                disabled={disabled || !menu.groups.length}
                onClick={workflow.startOrder}
              >
                {copy.start}
              </Button>
              <Button
                disabled={disabled}
                icon={<Icon name="Plus" size={20} />}
                onClick={(event) => workflow.open(event.currentTarget)}
              >
                {product.create}
              </Button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Groups({ workflow }: { workflow: CatalogWorkflow }) {
  const { menu } = workflow;
  const groups = menu.displayed;
  if (!groups.length)
    return (
      <div role="status">
        <EmptyState
          icon="Package"
          message={
            menu.groups.length ||
            menu.filters.category ||
            menu.filters.q ||
            menu.filters.status
              ? product.noMatches
              : copy.empty
          }
        />
      </div>
    );
  return (
    <div className="menu-groups">
      {groups.map(({ id, name, count, rows }) => {
        const expanded = menu.expansion.get(id) ?? false;
        return (
          <section key={id ?? "uncategorized"} aria-label={name}>
            <ExpandableSection
              label={name}
              expanded={expanded}
              onChange={(open) => menu.expand(id, open)}
              trailing={<span>{copy.count(count)}</span>}
            >
              {expanded &&
                (rows.length ? (
                  <>
                    <div
                      className="menu-row menu-head text-caption-strong text-text-muted"
                      aria-hidden="true"
                    >
                      <span>{product.product}</span>
                      <span>{product.sale}</span>
                      <span>{product.stock}</span>
                      <span>{product.availability}</span>
                    </div>
                    {rows.map((row) => {
                      const props = {
                        row,
                        name: menu.names.get(row.id) ?? row.name,
                        workflow,
                        disabled: !menu.current || workflow.busy,
                      };
                      return (
                        <div
                          key={row.id}
                          role="group"
                          aria-label={props.name}
                          className="menu-row text-body-small"
                        >
                          <MenuItem row={row} />
                          <div className="tabular-nums">
                            <span className="menu-field">{product.sale}</span>
                            <SalePrice row={row} />
                          </div>
                          <div>
                            <span className="menu-field">{product.stock}</span>
                            <Stock row={row} />
                          </div>
                          <div className="menu-availability">
                            <span className="menu-field">
                              {product.availability}
                            </span>
                            <Availability {...props} />
                          </div>
                          <ProductAction {...props} />
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <p className="menu-empty">
                    {count ? product.noMatches : copy.emptyGroup}
                  </p>
                ))}
            </ExpandableSection>
          </section>
        );
      })}
    </div>
  );
}

export function MenuPanel(props: Props) {
  const { workflow } = props;
  const { menu, draft, editor, error } = workflow;
  return (
    <section className="menu-panel mt-5 min-w-0 rounded-(--radius-16) border border-border bg-surface">
      <Toolbar {...props} />
      {!editor && error && (
        <InlineAlert role="alert" kind="error" message={error} />
      )}
      {menu.query.isPaused && <p role="status">{common.offline}</p>}
      {!menu.current && menu.query.fetchStatus === "idle" && (
        <div className="flex flex-wrap gap-3">
          <InlineAlert role="alert" kind="error" message={copy.error} />
          <Button variant="secondary" onClick={() => void menu.query.refetch()}>
            {common.retry}
          </Button>
        </div>
      )}
      {draft ? (
        <MenuOrder workflow={workflow} groups={draft.groups} />
      ) : (
        menu.query.data && !menu.invalid && <Groups workflow={workflow} />
      )}
    </section>
  );
}
