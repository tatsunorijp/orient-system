import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  InlineAlert,
  Pagination,
  Select,
  Switch,
  Table,
  TextField,
} from "../../../design-system";
import { catalogCopy as common } from "../copy";
import { productCopy as copy } from "../productCopy";
import { statuses, type ProductDTO } from "../api/products";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";

type Props = { workflow: CatalogWorkflow };
const number = new Intl.NumberFormat("es-PY", {
  maximumFractionDigits: 3,
  useGrouping: "always",
});
export function CategoryOptionsError({ workflow }: Props) {
  const { query, current } = workflow.options;
  if (query.isPaused) return <p role="status">{common.offline}</p>;
  if (query.isFetching || current) return null;
  return (
    <div className="flex flex-wrap gap-2">
      <InlineAlert kind="error" role="alert" message={copy.optionsError} />
      <Button variant="secondary" onClick={() => void query.refetch()}>
        {common.retry}
      </Button>
    </div>
  );
}
function ProductRow({ row, workflow }: { row: ProductDTO } & Props) {
  const { products, viewOnly, busy } = workflow;
  const { menu, inventory, stockStatus } = row;
  const tracked = inventory?.isEnabled;
  const active = menu?.isEnabled;
  const manual = !!menu?.isAvailable;
  const disabled = !products.current || busy;
  const warning =
    stockStatus === "low_stock" || stockStatus === "out_of_stock"
      ? stockStatus
      : undefined;
  return (
    <tr>
      <td>
        <div className="text-label">{row.name}</div>
        <div className="text-caption text-text-muted">
          {active
            ? tracked
              ? copy.both
              : copy.statuses.menu
            : tracked
              ? copy.stockOnly
              : copy.neither}
        </div>
      </td>
      <td>{row.categoryName ?? copy.uncategorized}</td>
      <td className="tabular-nums">
        {row.salePrice !== null ? (
          "G$ " + number.format(row.salePrice)
        ) : (
          <span className="text-text-muted">—</span>
        )}
      </td>
      <td className="text-center">
        {tracked ? (
          <div className="flex flex-col items-center justify-center gap-0.5">
            <span className="text-label tabular-nums">
              {number.format(inventory.stockQuantity)}{" "}
              {copy.units[inventory.unit][1]}
            </span>
            {warning && (
              <span
                className={
                  "text-caption-strong " +
                  (warning === "low_stock" ? "text-warning-text" : "text-error")
                }
              >
                {copy.statuses[warning]}
              </span>
            )}
          </div>
        ) : (
          <span className="text-text-muted">—</span>
        )}
      </td>
      <td>
        {active ? (
          <Switch
            size="small"
            label={manual ? copy.available : copy.unavailable}
            aria-label={copy.toggle(row.name)}
            disabled={disabled || viewOnly}
            checked={manual}
            onChange={() =>
              workflow.admitProduct({
                inline: true,
                method: "PATCH",
                id: row.id,
                expectedVersion: row.version,
                oldKey: row.imageKey,
                changes: { menu: { isAvailable: !manual } },
              })
            }
          />
        ) : (
          <span className="text-text-muted">{copy.statuses.not_menu}</span>
        )}
      </td>
      <td className="text-center">
        <IconButton
          size="small"
          aria-label={(viewOnly ? common.view : common.edit) + " " + row.name}
          disabled={disabled}
          onClick={(event) => workflow.open(event.currentTarget, row.id)}
        >
          <Icon name={viewOnly ? "Eye" : "Pencil"} size={16} />
        </IconButton>
      </td>
    </tr>
  );
}
export function ProductsPanel({
  workflow,
  canWrite,
}: Props & { canWrite: boolean }) {
  const { products: list, options, editor } = workflow;
  const { query, filters, rows, pagination } = list;
  const choices = options.query.data ?? [];
  const selected = filters.categoryId;
  const missing =
    selected &&
    selected !== "uncategorized" &&
    options.current &&
    !choices.some((option) => option.value === selected);
  return (
    <section className="product-panel mt-5 min-w-0 rounded-(--radius-16) border border-border bg-surface">
      <div className="product-toolbar flex flex-wrap items-start gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0 flex-[1_1_220px] sm:max-w-[292px]">
          <TextField
            ref={(node) => workflow.searchRef(node)}
            label={copy.search}
            placeholder={copy.search + "…"}
            type="search"
            icon="Search"
            value={list.input}
            error={list.invalid ? copy.searchError : undefined}
            onChange={(event) => list.changeSearch(event.target.value)}
          />
        </div>
        <div className="min-w-0 flex-[1_1_180px] sm:max-w-[230px]">
          <Select
            label={copy.categoryFilter}
            value={selected ?? ""}
            disabled={!options.current}
            options={[
              { value: "", label: copy.allCategories },
              ...choices,
              { value: "uncategorized", label: copy.uncategorized },
            ]}
            error={missing ? copy.missingCategory : undefined}
            onValueChange={(categoryId) =>
              list.filter({ categoryId: categoryId || undefined })
            }
          />
        </div>
        <div className="min-w-0 flex-[1_1_180px] sm:max-w-[222px]">
          <Select
            label={copy.statusFilter}
            value={filters.status ?? ""}
            options={[
              { value: "", label: copy.allStatuses },
              ...statuses.map((value) => ({
                value,
                label: copy.statuses[value],
              })),
            ]}
            onValueChange={(value) =>
              list.filter({
                status: statuses.find((status) => status === value),
              })
            }
          />
        </div>
        {canWrite && (
          <Button
            className="ms-auto min-w-[194px]"
            icon={<Icon name="Plus" size={20} />}
            disabled={workflow.blocked || !options.current || !list.current}
            onClick={(event) => workflow.open(event.currentTarget)}
          >
            {copy.create}
          </Button>
        )}
      </div>
      {!editor && !options.current && !options.query.isFetching && (
        <div className="p-4">
          <CategoryOptionsError workflow={workflow} />
        </div>
      )}
      {!editor && workflow.error && (
        <InlineAlert role="alert" kind="error" message={workflow.error} />
      )}
      {list.visible && (
        <>
          {query.isPaused && (
            <p role="status" className="p-4">
              {common.offline}
            </p>
          )}
          {query.fetchStatus === "idle" && !list.current && (
            <div className="flex flex-wrap gap-3 p-4">
              <InlineAlert
                role="alert"
                kind="error"
                message={rows ? copy.stale : copy.listError}
              />
              <Button variant="secondary" onClick={() => void query.refetch()}>
                {common.retry}
              </Button>
            </div>
          )}
          {!!rows?.length && (
            <Table
              label={common.allProducts}
              columns={[
                { label: copy.product },
                { label: common.category },
                { label: copy.sale },
                { label: copy.stock, align: "center" },
                { label: copy.availability },
                {
                  label: workflow.viewOnly ? common.view : common.edit,
                  align: "center",
                },
              ]}
            >
              {rows.map((row) => (
                <ProductRow key={row.id} row={row} workflow={workflow} />
              ))}
            </Table>
          )}
          {list.current && !rows?.length && (
            <div role="status">
              <EmptyState
                icon="Package"
                message={
                  filters.q || selected || filters.status
                    ? copy.noMatches
                    : copy.empty
                }
              />
            </div>
          )}
          {pagination && (
            <Pagination
              {...pagination}
              labels={{ ...common.pagination, navigation: copy.pages }}
            />
          )}
        </>
      )}
    </section>
  );
}
