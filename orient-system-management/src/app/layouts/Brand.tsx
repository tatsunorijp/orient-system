import { Icon } from "../../design-system";
import { copy } from "../copy";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-(--radius-12) bg-primary text-on-primary">
        <Icon name="Store" size={22} />
      </span>
      <span className="text-heading-3">
        {compact ? copy.product : copy.manager}
      </span>
    </div>
  );
}
