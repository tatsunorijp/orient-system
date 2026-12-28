import { Fragment, useId } from "react";
import { Button, IconButton } from "./Actions";
import { Icon } from "./Icon";
import { Select } from "./Select";

interface PaginationProps {
  page: number;
  pageSize: number;
  pageSizes: readonly number[];
  totalItems: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  labels: {
    navigation: string;
    pageSize: string;
    previous: string;
    next: string;
    page: (page: number) => string;
  };
}

export function Pagination({
  page,
  pageSize,
  pageSizes,
  totalItems,
  onPageChange,
  onPageSizeChange,
  labels,
}: PaginationProps) {
  const id = useId();
  const last = Math.max(1, Math.ceil(totalItems / pageSize));
  const current = Math.min(last, Math.max(1, page));
  const pages = [
    ...new Set([1, current - 1, current, current + 1, last]),
  ].filter((number) => number >= 1 && number <= last);

  function goToNeighbor(number: number) {
    // The arrow can become disabled at the boundary. Its neighbor is already visible.
    document.getElementById(id + "-" + number)?.focus();
    onPageChange(number);
  }

  return (
    <nav data-ui="pagination" aria-label={labels.navigation}>
      <Select
        label={labels.pageSize}
        options={pageSizes.map((size) => ({
          value: String(size),
          label: String(size),
        }))}
        value={String(pageSize)}
        onValueChange={(value) => onPageSizeChange(Number(value))}
      />
      <div className="flex flex-wrap items-center justify-center gap-2">
        <IconButton
          size="small"
          aria-label={labels.previous}
          disabled={current === 1}
          onClick={() => goToNeighbor(current - 1)}
        >
          <Icon name="ChevronLeft" size={16} />
        </IconButton>
        {pages.map((number, index) => (
          <Fragment key={number}>
            {number - (pages[index - 1] ?? 0) > 1 && (
              <span aria-hidden="true" className="text-text-muted">
                …
              </span>
            )}
            <Button
              id={id + "-" + number}
              size="small"
              variant={number === current ? "primary" : "secondary"}
              aria-label={labels.page(number)}
              aria-current={number === current ? "page" : undefined}
              onClick={() => {
                if (number !== current) onPageChange(number);
              }}
            >
              {number}
            </Button>
          </Fragment>
        ))}
        <IconButton
          size="small"
          aria-label={labels.next}
          disabled={current === last}
          onClick={() => goToNeighbor(current + 1)}
        >
          <Icon name="ChevronRight" size={16} />
        </IconButton>
      </div>
    </nav>
  );
}
