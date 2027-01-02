import { Icon } from "../../../design-system";
import type { ProductDTO } from "../api/products";

export function MenuItem({ row }: { row: ProductDTO }) {
  return (
    <div className="menu-item flex min-w-0 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-(--radius-8) bg-surface-muted text-icon-muted">
        <Icon name="Image" size={20} />
      </span>
      <div className="min-w-0">
        <div className="text-label">{row.name}</div>
        {row.subtitle && (
          <div className="text-caption text-text-muted">{row.subtitle}</div>
        )}
      </div>
    </div>
  );
}
