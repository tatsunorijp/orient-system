import { useEditorSnapshot } from "../hooks/useEditorSnapshot";
import { CatalogDialog, DetailStatus } from "./EditorFeedback";
import { useEffect, useRef, useState } from "react";
import {
  Button,
  InlineAlert,
  TextArea,
  TextField,
} from "../../../design-system";
import type { CategoryDTO } from "../api/categories";
import { validateDraft } from "../api/categoryWrites";
import { catalogCopy as copy } from "../copy";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";

type Props = { workflow: CatalogWorkflow };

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

type Detail = NonNullable<CatalogWorkflow["detail"]>;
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
  const { current } = detail;
  const view = workflow.editor?.view;
  const snapshot = useEditorSnapshot(workflow, detail);
  const unavailable = !current || current.version !== snapshot?.version;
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
      {!view && snapshot && (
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

export function CategoryEditor({ workflow }: Props) {
  const { editor, detail, loading } = workflow;
  const [confirm, setConfirm] = useState<CategoryDTO>();
  if (!editor) return null;
  return (
    <CatalogDialog
      workflow={workflow}
      title={
        editor.view ? copy.viewTitle : editor.id ? copy.editTitle : copy.create
      }
      confirm={confirm}
      dismiss={() => setConfirm(undefined)}
    >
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
    </CatalogDialog>
  );
}
