import { Icon, IconButton, Switch } from "../../../design-system";
import { catalogCopy as common } from "../copy";
import { productCopy as copy } from "../productCopy";
import type { ProductDTO } from "../api/products";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";
type Props = { workflow: CatalogWorkflow };
const number = new Intl.NumberFormat("es-PY", {
  maximumFractionDigits: 3,
  useGrouping: "always",
});
type RowProps = Props & { row: ProductDTO; disabled: boolean; name?: string };
export function SalePrice({ row }: { row: ProductDTO }) {
  return row.salePrice !== null ? (
    "G$ " + number.format(row.salePrice)
  ) : (
    <span className="text-text-muted">—</span>
  );
}
export function Stock({ row }: { row: ProductDTO }) {
  const { inventory, stockStatus } = row;
  const tracked = inventory?.isEnabled;
  const warning =
    stockStatus === "low_stock" || stockStatus === "out_of_stock"
      ? stockStatus
      : undefined;
  return tracked ? (
    <div className="flex flex-col items-center justify-center gap-0.5">
      <span className="text-label tabular-nums">
        {number.format(inventory.stockQuantity)} {copy.units[inventory.unit][1]}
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
    <span className="relative text-text-muted">
      <span aria-hidden="true">—</span>
      <span className="sr-only">{copy.untracked}</span>
    </span>
  );
}
export function Availability({
  row,
  workflow,
  disabled,
  name = row.name,
}: RowProps) {
  const active = row.menu?.isEnabled,
    manual = !!row.menu?.isAvailable;
  const { viewOnly } = workflow;
  return active ? (
    <Switch
      size="small"
      label={manual ? copy.available : copy.unavailable}
      aria-label={copy.toggle(name)}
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
  );
}
export function ProductAction({
  row,
  workflow,
  disabled,
  name = row.name,
}: RowProps) {
  const { viewOnly } = workflow;
  return (
    <IconButton
      size="small"
      aria-label={(viewOnly ? common.view : common.edit) + " " + name}
      disabled={disabled}
      onClick={(event) => workflow.open(event.currentTarget, row.id)}
    >
      <Icon name={viewOnly ? "Eye" : "Pencil"} size={16} />
    </IconButton>
  );
}
