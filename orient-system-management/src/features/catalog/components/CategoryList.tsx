import { useState, type ReactNode } from "react";
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  InlineAlert,
  Pagination,
  Table,
  TextField,
} from "../../../design-system";
import type { CategoryDTO } from "../api/categories";
import { catalogCopy as copy } from "../copy";
import type { CategoryWorkflow } from "../hooks/useCategoryWorkflow";

function ListResults({
  workflow,
  verified,
}: {
  workflow: CategoryWorkflow;
  verified: boolean;
}) {
  const { list } = workflow;
  const { query, q, rows, pagination } = list;
  const failed = query.fetchStatus === "idle" && !list.current;
  const actionLabel = workflow.viewOnly ? copy.view : copy.edit;
  const columns = [
    { label: copy.category },
    { label: copy.description },
    { label: copy.products, align: "center" as const },
    { label: actionLabel, align: "center" as const },
  ];
  return (
    <>
      {query.isPaused && (
        <p role="status" className="px-5 py-3 text-body-small text-text-muted">
          {copy.offline}
        </p>
      )}
      {failed && (
        <div className="flex flex-wrap items-center gap-3 px-5 py-3">
          <InlineAlert
            role="alert"
            kind="error"
            message={rows ? copy.stale : copy.listError}
          />
          <Button variant="secondary" onClick={() => void query.refetch()}>
            {copy.retry}
          </Button>
        </div>
      )}
      {rows && rows.length > 0 && (
        <Table label={copy.categories} columns={columns}>
          {rows.map((category) => (
            <CategoryRow
              key={category.id}
              category={category}
              action={
                <IconButton
                  size="small"
                  aria-label={actionLabel + " " + category.name}
                  disabled={!verified || workflow.busy}
                  onClick={(event) =>
                    workflow.open(event.currentTarget, category.id)
                  }
                >
                  <Icon name={workflow.viewOnly ? "Eye" : "Pencil"} size={16} />
                </IconButton>
              }
            />
          ))}
        </Table>
      )}
      {list.current && !rows?.length && (
        <div role="status">
          <EmptyState icon="Shapes" message={q ? copy.noMatches : copy.empty} />
        </div>
      )}
      {pagination && <Pagination {...pagination} labels={copy.pagination} />}
    </>
  );
}

function CategoryRow({
  category,
  action,
}: {
  category: CategoryDTO;
  action: ReactNode;
}) {
  return (
    <tr>
      <td>
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-(--radius-10) bg-surface-muted text-icon-muted">
            <Icon name="Shapes" size={20} />
          </span>
          <span className="min-w-0 text-label">{category.name}</span>
        </div>
      </td>
      <td className="whitespace-pre-wrap text-text-muted">
        {category.description ?? "—"}
      </td>
      <td className="text-center">{category.productCount}</td>
      <td className="text-center">{action}</td>
    </tr>
  );
}

export function CategoriesPanel({
  workflow,
  canWrite,
}: {
  workflow: CategoryWorkflow;
  canWrite: boolean;
}) {
  const { list } = workflow;
  const [verified, setVerified] = useState(false);
  if (!verified && list.current) setVerified(true);
  const disabled = workflow.blocked || !verified;
  return (
    <section className="category-panel mt-5 min-w-0 rounded-(--radius-16) border border-border bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div className="category-search w-full max-w-80">
          <TextField
            ref={(node) => workflow.searchRef(node)}
            label={copy.search}
            placeholder={copy.search + "…"}
            type="search"
            icon="Search"
            value={list.input}
            error={list.invalid ? copy.invalidSearch : undefined}
            onChange={(event) => list.changeSearch(event.target.value)}
          />
        </div>
        {canWrite && (
          <Button
            disabled={disabled}
            className="min-w-[194px]"
            icon={<Icon name="Plus" size={20} />}
            onClick={(event) => workflow.open(event.currentTarget)}
          >
            {copy.create}
          </Button>
        )}
      </div>
      {list.visible && <ListResults workflow={workflow} verified={verified} />}
    </section>
  );
}
