import { useEffect, useRef } from "react";
import { Button, InlineAlert, Modal } from "../../../design-system";
import { normalizedName, type CategoryDTO } from "../api/categories";
import type { CategoryIntent } from "../api/categoryWrites";
import { catalogCopy as copy } from "../copy";
import type { CategoryWorkflow, Review } from "../hooks/useCategoryWorkflow";
import { useCategoryList, useDetail } from "../queries/categories";
import { ListResults } from "./CategoryList";

export function ReviewNotice({ workflow }: { workflow: CategoryWorkflow }) {
  const notice = useRef<HTMLDivElement>(null);
  const { state } = workflow.operation;
  const focusReview =
    !!workflow.review &&
    !!workflow.editor &&
    !workflow.reviewing &&
    !workflow.checking &&
    !(state.phase === "needsReconciliation" && state.showAlert);
  useEffect(() => {
    if (focusReview) notice.current?.querySelector("button")?.focus();
  }, [focusReview]);
  if (!workflow.review) return null;
  return (
    <div ref={notice} className="mt-4 flex flex-wrap items-center gap-3">
      <InlineAlert
        role="alert"
        kind="warning"
        message={copy[workflow.review.kind]}
      />
      <Button
        variant="secondary"
        disabled={workflow.checking}
        onClick={(event) => workflow.startReview(event.currentTarget)}
      >
        {copy.review}
      </Button>
    </div>
  );
}

export function CurrentCategory({ category }: { category: CategoryDTO }) {
  return (
    <div className="grid gap-1 text-body-small">
      <strong>
        {copy.actual} · {copy.version(category.version)}
      </strong>
      <p>{category.name}</p>
      <p className="whitespace-pre-wrap text-text-muted">
        {category.description ?? "—"}
      </p>
      <p>
        {copy.products} · {category.productCount}
      </p>
    </div>
  );
}

export function DetailStatus({
  detail,
}: {
  detail: ReturnType<typeof useDetail>;
}) {
  const { query, missing } = detail;
  if (missing)
    return <InlineAlert role="alert" kind="warning" message={copy.missing} />;
  if (query.isPaused) return <p role="status">{copy.offline}</p>;
  if (!query.isFetchedAfterMount || query.isFetching)
    return <p role="status">{copy.loadingDetail}</p>;
  if (query.isError)
    return (
      <div className="flex flex-wrap items-center gap-3">
        <InlineAlert role="alert" kind="error" message={copy.detailError} />
        <Button variant="secondary" onClick={() => void query.refetch()}>
          {copy.retry}
        </Button>
      </div>
    );
}

type EvidenceProps = {
  kind: Review["kind"];
  resolve: CategoryWorkflow["resolve"];
};

function NameReview({ name, kind, resolve }: EvidenceProps & { name: string }) {
  const list = useCategoryList(name);
  const matches = list.rows?.filter(
    (row) => normalizedName(row.name) === normalizedName(name),
  );
  const sufficient = kind !== "uncertain" || matches?.length === 1;
  return (
    <>
      <div className="category-panel min-w-0 rounded-(--radius-16) border border-border">
        <ListResults list={list} />
      </div>
      {list.current && matches?.length === 1 && (
        <p>
          {copy.match} <strong>{matches[0]?.name}</strong>
        </p>
      )}
      {list.current && !sufficient && <p role="status">{copy.noEvidence}</p>}
      <div className="flex flex-wrap gap-3">
        {!list.query.isError && (
          <Button
            variant="secondary"
            disabled={list.query.fetchStatus !== "idle"}
            onClick={() => void list.query.refetch()}
          >
            {copy.reviewAgain}
          </Button>
        )}
        {list.current && sufficient && (
          <Button
            onClick={() => {
              if (list.stillCurrent()) resolve();
            }}
          >
            {kind === "uncertain" ? copy.acceptMatch : copy.reviewed}
          </Button>
        )}
      </div>
    </>
  );
}

function TargetReview({
  intent,
  kind,
  resolve,
  editing,
}: EvidenceProps & {
  editing: boolean;
  intent: Exclude<CategoryIntent, { method: "POST" }>;
}) {
  const detail = useDetail(intent.id);
  const { current, missing, query } = detail;
  const sufficient =
    missing ||
    (current &&
      (kind !== "uncertain" || current.version > intent.expectedVersion));
  return (
    <>
      <DetailStatus detail={detail} />
      {current && <CurrentCategory category={current} />}
      {current && !sufficient && <p role="status">{copy.noEvidence}</p>}
      <div className="flex flex-wrap gap-3">
        {(!query.isError || missing) && (
          <Button
            variant="secondary"
            disabled={query.fetchStatus !== "idle"}
            onClick={() => void query.refetch()}
          >
            {copy.reviewAgain}
          </Button>
        )}
        {sufficient && (
          <Button
            onClick={() => {
              if (detail.stillCurrent()) resolve(current);
            }}
          >
            {kind === "conflict" && current && editing
              ? copy.adopt
              : copy.reviewed}
          </Button>
        )}
      </div>
    </>
  );
}

export function CategoryReview({
  workflow,
  review,
}: {
  workflow: CategoryWorkflow;
  review: Review;
}) {
  const { intent, kind } = review;
  const props = { kind, resolve: workflow.resolve };
  return (
    <Modal
      open
      title={copy.review}
      closeLabel={copy.close}
      onClose={workflow.closeReview}
    >
      <div className="category-review mt-5 grid gap-4 text-body-small">
        <strong>{copy.intended[intent.method]}</strong>
        <div>
          <p>{intent.name}</p>
          {intent.method !== "DELETE" && (
            <p className="whitespace-pre-wrap">{intent.description ?? "—"}</p>
          )}
          {intent.method !== "POST" && (
            <p className="text-text-muted">
              {copy.version(intent.expectedVersion)} · {intent.id}
            </p>
          )}
        </div>
        {kind === "uncertain" && <p>{copy.authorship}</p>}
        {intent.method === "POST" ? (
          <NameReview {...props} name={intent.name} />
        ) : (
          <TargetReview
            {...props}
            intent={intent}
            editing={!!workflow.editor}
          />
        )}
      </div>
    </Modal>
  );
}
