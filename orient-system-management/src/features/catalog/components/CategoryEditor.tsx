import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Alert,
  Button,
  InlineAlert,
  Modal,
  TextArea,
  TextField,
} from "../../../design-system";
import type { CategoryDTO } from "../api/categories";
import { validateDraft } from "../api/categoryWrites";
import { catalogCopy as copy } from "../copy";
import type { CategoryWorkflow } from "../hooks/useCategoryWorkflow";
import { CategoryToast } from "./CategoryToast";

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

type Detail = NonNullable<CategoryWorkflow["detail"]>;

function detailMessage({ query, current, missing }: Detail) {
  if (missing) return copy.missing;
  if (query.isPaused) return copy.offline;
  if (!query.isFetching && !current) return copy.detailError;
}

function DetailStatus({ detail }: { detail: Detail }) {
  const message = detailMessage(detail);
  if (!message) return null;
  if (detail.missing)
    return <InlineAlert role="alert" kind="warning" message={message} />;
  if (detail.query.isPaused) return <p role="status">{message}</p>;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <InlineAlert role="alert" kind="error" message={message} />
      <Button variant="secondary" onClick={() => void detail.query.refetch()}>
        {copy.retry}
      </Button>
    </div>
  );
}

function CategoryDetail({
  detail,
  workflow,
  confirming,
  onDelete,
}: Props & {
  detail: Detail;
  confirming: boolean;
  onDelete: (snapshot: CategoryDTO) => void;
}) {
  const { current, missing } = detail;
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

  const unavailable = !current || changed;
  return (
    <>
      {!confirming && <DetailStatus detail={detail} />}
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

function DeleteConfirmation({
  workflow,
  target,
  close,
}: Props & { target: CategoryDTO; close: () => void }) {
  const { detail } = workflow;
  const message = detail && detailMessage(detail);
  const eligible =
    !workflow.blocked &&
    !workflow.loading &&
    detail?.current?.id === target.id &&
    detail.current.version === target.version;
  // Retire callbacks on dismissal, temporary unavailability and replacement.
  const admission = useRef<(() => void) | undefined>(undefined);
  function dismiss() {
    if (admission.current !== remove || workflow.loading) return;
    admission.current = undefined;
    close();
  }
  function retry() {
    if (admission.current === remove && !workflow.loading)
      void detail?.query.refetch();
  }
  function remove() {
    if (admission.current !== remove || !eligible) return;
    if (
      workflow.submit({
        method: "DELETE",
        name: target.name,
        id: target.id,
        expectedVersion: target.version,
      })
    )
      dismiss();
  }
  useLayoutEffect(() => {
    admission.current = remove;
    return () => {
      admission.current = undefined;
    };
  });
  return (
    <Alert
      open
      title={copy.confirm}
      closeLabel={copy.close}
      onClose={dismiss}
      description={[copy.confirmText(target.name), workflow.warning ?? message]
        .filter(Boolean)
        .join(" ")}
      cancelLabel={copy.cancel}
      action={
        eligible
          ? { label: copy.remove, onClick: remove }
          : detail && message === copy.detailError
            ? { label: copy.retry, onClick: retry }
            : undefined
      }
    />
  );
}

export function CategoryEditor({ workflow }: Props) {
  const { editor, detail, toast, loading } = workflow;
  const [confirm, setConfirm] = useState<CategoryDTO>();
  const body = useRef<HTMLDivElement>(null);
  // A repair can reopen an editor while loading is already on the top layer.
  // Defer a new shell, but keep a mounted one through every refresh.
  const [ready, setReady] = useState(!loading);
  if (!ready && !loading) setReady(true);
  useLayoutEffect(() => {
    const dialog = body.current?.closest("dialog");
    if (
      !loading &&
      !confirm &&
      dialog &&
      (document.activeElement === document.body ||
        document.activeElement === dialog)
    )
      dialog.querySelector("button")?.focus({ preventScroll: true });
  }, [loading, confirm, editor, workflow.warning, toast]);
  if (!editor || !ready) return null;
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
          <CategoryNotice workflow={workflow} />
          {editor.id ? (
            detail && (
              <CategoryDetail
                detail={detail}
                workflow={workflow}
                confirming={!!confirm}
                onDelete={(target) => {
                  if (!loading && detail.stillCurrent()) setConfirm(target);
                }}
              />
            )
          ) : (
            <CategoryForm workflow={workflow} />
          )}
        </div>
        {toast && (
          <CategoryToast
            title={toast.title}
            covered={loading || !!confirm}
            dismiss={workflow.dismiss}
          />
        )}
      </Modal>
      {/* Sibling portals keep Escape in the top dialog. */}
      {confirm && (
        <DeleteConfirmation
          workflow={workflow}
          target={confirm}
          close={() => setConfirm(undefined)}
        />
      )}
    </>
  );
}
