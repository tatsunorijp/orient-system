import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  InlineAlert,
  Modal,
  TextArea,
  TextField,
} from "../../../design-system";
import { categoryImpact } from "../queries/invalidation";
import type { CategoryDTO } from "../api/categories";
import { validateDraft } from "../api/categoryWrites";
import { catalogCopy as copy } from "../copy";
import type { CategoryWorkflow } from "../hooks/useCategoryWorkflow";
import { useDetail } from "../queries/categories";
import { catalogKeys } from "../queries/keys";

type Props = { workflow: CategoryWorkflow };

function CategoryForm({
  workflow,
  snapshot,
  unavailable,
  confirming,
  onDelete,
}: Props & {
  snapshot?: CategoryDTO;
  unavailable?: boolean;
  confirming?: boolean;
  onDelete?: () => void;
}) {
  const [name, setName] = useState(snapshot?.name ?? "");
  const [description, setDescription] = useState(snapshot?.description ?? "");
  const [nameTouched, touchName] = useState(false);
  const [descriptionTouched, touchDescription] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const disabled = workflow.blocked || !!unavailable;
  const duplicate = workflow.error === copy.duplicate;
  const { fields, invalidName, invalidDescription } = validateDraft(
    name,
    description,
  );
  const changed =
    fields &&
    (!snapshot ||
      fields.name !== snapshot.name ||
      fields.description !== snapshot.description);
  useEffect(() => {
    if (duplicate) nameField.current?.focus();
  }, [duplicate]);

  function save() {
    if (disabled || confirming) return;
    touchName(true);
    touchDescription(true);
    if (!fields || duplicate) {
      if (invalidName || duplicate) nameField.current?.focus();
      else descriptionField.current?.focus();
      return;
    }
    if (!changed) return;
    workflow.submit(
      snapshot
        ? {
            method: "PATCH",
            id: snapshot.id,
            expectedVersion: snapshot.version,
            ...fields,
          }
        : { method: "POST", ...fields },
    );
  }

  return (
    <form
      noValidate
      className="category-form"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <TextField
        ref={nameField}
        label={copy.name}
        required
        placeholder={copy.namePlaceholder}
        value={name}
        readOnly={disabled}
        error={
          nameTouched && invalidName
            ? copy.invalidName
            : duplicate
              ? copy.duplicate
              : undefined
        }
        onBlur={() => touchName(true)}
        onKeyDown={(event) => {
          // A disabled default submit button suppresses implicit submission.
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            !fields
          ) {
            event.preventDefault();
            save();
          }
        }}
        onChange={(event) => {
          touchName(true);
          setName(event.target.value);
          workflow.clearError();
        }}
      />
      <TextArea
        ref={descriptionField}
        rows={2}
        label={copy.description}
        value={description}
        readOnly={disabled}
        error={
          descriptionTouched && invalidDescription
            ? copy.invalidDescription
            : undefined
        }
        onBlur={() => touchDescription(true)}
        onChange={(event) => {
          touchDescription(true);
          setDescription(event.target.value);
          if (!duplicate) workflow.clearError();
        }}
      />
      {workflow.error && !duplicate && (
        <InlineAlert role="alert" kind="error" message={workflow.error} />
      )}
      <div className="category-actions flex flex-wrap justify-end gap-3 border-t border-border">
        {snapshot && (
          <Button
            className="me-auto min-w-[110px]"
            variant="danger"
            disabled={disabled}
            onClick={onDelete}
          >
            {copy.remove}
          </Button>
        )}
        <Button
          className="min-w-[116px]"
          variant="secondary"
          onClick={workflow.close}
        >
          {copy.cancel}
        </Button>
        <Button
          className={snapshot ? "min-w-[146px]" : "min-w-[118px]"}
          type="submit"
          disabled={disabled || !changed || duplicate}
        >
          {snapshot ? copy.save : copy.submit}
        </Button>
      </div>
    </form>
  );
}

function DetailStatus({ detail }: { detail: ReturnType<typeof useDetail> }) {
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

function CategoryDetail({
  id,
  workflow,
  confirming,
  onDelete,
}: Props & {
  id: string;
  confirming: boolean;
  onDelete: (snapshot: CategoryDTO) => void;
}) {
  const client = useQueryClient();
  const detail = useDetail(id);
  const { current, missing } = detail;
  const [lists] = useState(() =>
    categoryImpact(client, catalogKeys.categoryLists),
  );
  const [snapshot, setSnapshot] = useState<CategoryDTO>();

  const view = workflow.editor?.view;
  if (!view && !snapshot && current) setSnapshot(current);
  const changed =
    !!snapshot && !!current && snapshot.version !== current.version;
  const { markStale, warning, busy } = workflow;
  useLayoutEffect(() => {
    if (
      view ||
      warning ||
      busy ||
      (!changed && !missing) ||
      !detail.stillCurrent()
    )
      return;
    markStale();
  }, [busy, changed, detail, markStale, missing, view, warning]);

  const refreshMissing = missing && !warning && !busy;
  useEffect(() => {
    if (refreshMissing) lists.refresh();
  }, [refreshMissing, lists]);
  const unavailable = !current || changed;
  return (
    <>
      <DetailStatus detail={detail} />
      {view && current && (
        <div className="category-form">
          <TextField label={copy.name} readOnly value={current.name} />
          <TextArea
            label={copy.description}
            rows={2}
            readOnly
            value={current.description ?? "—"}
          />
          <p className="text-body-small">
            {copy.products} · {current.productCount}
          </p>
        </div>
      )}
      {snapshot && (
        <CategoryForm
          workflow={workflow}
          snapshot={snapshot}
          unavailable={unavailable}
          confirming={confirming}
          onDelete={() => onDelete(snapshot)}
        />
      )}
    </>
  );
}

export function CategoryNotice({ workflow }: Props) {
  if (!workflow.warning) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <InlineAlert role="alert" kind="warning" message={workflow.warning} />
      {workflow.repair && (
        <>
          <Button
            variant="secondary"
            disabled={workflow.repairing}
            onClick={() => void workflow.repairView()}
          >
            {copy.finishRepair}
          </Button>
          {workflow.repairError && (
            <InlineAlert role="alert" kind="error" message={copy.repairError} />
          )}
        </>
      )}
    </div>
  );
}

export function CategoryEditor({
  workflow,
  toast,
}: Props & { toast: ReactNode }) {
  const editor = workflow.editor;
  const [confirm, setConfirm] = useState<CategoryDTO>();
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (
      editor?.transition ||
      workflow.warning ||
      document.activeElement === document.body
    ) {
      body.current?.closest("dialog")?.querySelector("button")?.focus();
    }
  }, [editor, workflow.warning, workflow.toast]);
  if (!editor) return null;
  return (
    <>
      <Modal
        open
        title={
          editor.view
            ? copy.viewTitle
            : editor.id
              ? copy.editTitle
              : copy.create
        }
        closeLabel={copy.close}
        onClose={workflow.close}
      >
        <div className="category-editor" ref={body}>
          {toast}
          <CategoryNotice workflow={workflow} />
          {editor.transition ? (
            <p role="status">{copy.loadingDetail}</p>
          ) : editor.id ? (
            <CategoryDetail
              id={editor.id}
              workflow={workflow}
              confirming={!!confirm}
              onDelete={setConfirm}
            />
          ) : (
            <CategoryForm workflow={workflow} />
          )}
        </div>
      </Modal>
      {/* Sibling portals keep Escape in the top dialog. */}
      {confirm && (
        <Alert
          open
          title={copy.confirm}
          closeLabel={copy.close}
          onClose={() => setConfirm(undefined)}
          description={copy.confirmText(confirm.name)}
          cancelLabel={copy.cancel}
          action={
            workflow.blocked
              ? undefined
              : {
                  label: copy.remove,
                  onClick: () => {
                    setConfirm(undefined);
                    workflow.submit({
                      method: "DELETE",
                      name: confirm.name,
                      id: confirm.id,
                      expectedVersion: confirm.version,
                    });
                  },
                }
          }
        />
      )}
    </>
  );
}
