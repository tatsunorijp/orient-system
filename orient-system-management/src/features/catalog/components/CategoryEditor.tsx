import { useEffect, useRef, useState } from "react";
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
import { CurrentCategory, DetailStatus, ReviewNotice } from "./CategoryReview";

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
  confirming: boolean;
  onDelete: () => void;
}) {
  const [name, setName] = useState(snapshot?.name ?? "");
  const [description, setDescription] = useState(snapshot?.description ?? "");
  const [invalid, setInvalid] = useState<"name" | "description">();
  const nameField = useRef<HTMLInputElement>(null);
  const descriptionField = useRef<HTMLTextAreaElement>(null);
  const disabled = workflow.blocked || unavailable;
  const duplicate = workflow.error === copy.duplicate;
  useEffect(() => {
    if (duplicate || invalid === "name") nameField.current?.focus();
    else if (invalid === "description") descriptionField.current?.focus();
  }, [duplicate, invalid]);

  const reviewed = workflow.editor?.reviewed;
  useEffect(() => {
    if (reviewed) nameField.current?.focus();
  }, [reviewed]);

  function save() {
    if (disabled || confirming) return;
    const { fields, error } = validateDraft(name, description);
    setInvalid(error);
    if (!fields) return;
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
        readOnly={workflow.blocked}
        error={
          invalid === "name"
            ? copy.invalidName
            : duplicate
              ? copy.duplicate
              : undefined
        }
        onChange={(event) => {
          setName(event.target.value);
          if (invalid === "name") setInvalid(undefined);
          workflow.clearError();
        }}
      />
      <TextArea
        ref={descriptionField}
        rows={2}
        label={copy.description}
        value={description}
        readOnly={workflow.blocked}
        error={invalid === "description" ? copy.invalidDescription : undefined}
        onChange={(event) => {
          setDescription(event.target.value);
          if (invalid === "description") setInvalid(undefined);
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
          disabled={disabled}
        >
          {snapshot ? copy.save : copy.submit}
        </Button>
      </div>
    </form>
  );
}

function EditorDialog({
  workflow,
  detail,
}: Props & { detail?: ReturnType<typeof useDetail> }) {
  const [initial, setInitial] = useState<CategoryDTO>();
  const [confirm, setConfirm] = useState(false);
  if (!initial && detail?.current) setInitial(detail.current);
  const snapshot = workflow.editor?.reviewed ?? initial;
  const changed =
    snapshot && detail?.current && snapshot.version !== detail.current.version;
  const unavailable = !!detail && (!detail.current || changed);
  const disabled = unavailable || workflow.blocked;
  return (
    <>
      <Modal
        open
        title={detail ? copy.editTitle : copy.create}
        closeLabel={copy.close}
        onClose={workflow.close}
      >
        <div className="category-editor">
          <ReviewNotice workflow={workflow} />
          {detail && <DetailStatus detail={detail} />}
          {changed && detail.current && !workflow.review && (
            <div className="grid gap-3 text-body-small">
              <InlineAlert kind="warning" role="alert" message={copy.changed} />
              <CurrentCategory category={detail.current} />
              <Button
                variant="secondary"
                onClick={() => workflow.adopt(detail.current)}
              >
                {copy.adopt}
              </Button>
            </div>
          )}
          {(!detail || snapshot) && (
            <CategoryForm
              workflow={workflow}
              snapshot={snapshot}
              unavailable={unavailable}
              confirming={confirm}
              onDelete={() => setConfirm(true)}
            />
          )}
        </div>
      </Modal>
      {/* Sibling portals keep Escape in the top dialog. */}
      {snapshot && confirm && (
        <Alert
          open
          title={copy.confirm}
          closeLabel={copy.close}
          onClose={() => setConfirm(false)}
          description={copy.confirmText(snapshot.name)}
          cancelLabel={copy.cancel}
          action={
            disabled
              ? undefined
              : {
                  label: copy.remove,
                  onClick: () => {
                    setConfirm(false);
                    workflow.submit({
                      method: "DELETE",
                      name: snapshot.name,
                      id: snapshot.id,
                      expectedVersion: snapshot.version,
                    });
                  },
                }
          }
        />
      )}
    </>
  );
}

function EditCategory({ id, workflow }: Props & { id: string }) {
  const client = useQueryClient();
  const detail = useDetail(id);
  const [lists] = useState(() =>
    categoryImpact(client, catalogKeys.categoryLists),
  );
  const refreshMissing = detail.missing && !workflow.review;
  useEffect(() => {
    if (refreshMissing) lists.refresh();
  }, [lists, refreshMissing]);
  return <EditorDialog workflow={workflow} detail={detail} />;
}

export function CategoryEditor({ workflow }: Props) {
  const id = workflow.editor?.id;
  return id ? (
    <EditCategory id={id} workflow={workflow} />
  ) : (
    <EditorDialog workflow={workflow} />
  );
}
