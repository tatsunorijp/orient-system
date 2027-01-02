import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { CatalogToast } from "./CatalogToast";
import { Alert, Button, InlineAlert, Modal } from "../../../design-system";
import type { CategoryDTO } from "../api/categories";
import type { ProductDTO } from "../api/products";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";
import { catalogCopy as copy } from "../copy";
import { productCopy } from "../productCopy";
type Props = { workflow: CatalogWorkflow };
type Detail = NonNullable<CatalogWorkflow["detail" | "product"]>;

function detailMessage({ query, current, missing }: Detail, product = false) {
  if (missing) return product ? productCopy.missing : copy.missing;
  if (query.isPaused) return copy.offline;
  if (!query.isFetching && !current)
    return product ? productCopy.detailError : copy.detailError;
}

export function DetailStatus({
  detail,
  product,
}: {
  detail: Detail;
  product?: boolean;
}) {
  const message = detailMessage(detail, product);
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

export function CatalogNotice({ workflow }: Props) {
  if (!workflow.warning && !workflow.cleanupWarning) return null;
  return (
    <div className="flex flex-wrap items-center gap-3">
      {workflow.warning && (
        <InlineAlert role="alert" kind="warning" message={workflow.warning} />
      )}
      {workflow.cleanupWarning && (
        <InlineAlert
          role="alert"
          kind="warning"
          message={workflow.cleanupWarning}
        />
      )}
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
}: Props & { target: CategoryDTO | ProductDTO; close: () => void }) {
  const product = "stockStatus" in target;
  const detail = product ? workflow.product : workflow.detail;
  const labels = product ? productCopy : copy;
  const message = detail && detailMessage(detail, product);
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
      product
        ? workflow.admitProduct({
            method: "DELETE",
            id: target.id,
            expectedVersion: target.version,
          })
        : workflow.submit({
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
      title={labels.confirm}
      closeLabel={copy.close}
      onClose={dismiss}
      description={[
        labels.confirmText(target.name),
        workflow.warning ?? message,
      ]
        .filter(Boolean)
        .join(" ")}
      cancelLabel={copy.cancel}
      action={
        eligible
          ? { label: copy.remove, onClick: remove }
          : detail && message === labels.detailError
            ? { label: copy.retry, onClick: retry }
            : undefined
      }
    />
  );
}

// Keep one native shell through refresh. A repaired editor must not mount
// above an existing loading dialog. Confirmation stays a sibling portal.
export function CatalogDialog({
  workflow,
  title,
  confirm,
  dismiss,
  children,
  product,
}: Props & {
  title: string;
  confirm?: CategoryDTO | ProductDTO;
  dismiss: () => void;
  children: ReactNode;
  product?: boolean;
}) {
  const { editor, loading, toast } = workflow;
  const body = useRef<HTMLDivElement>(null);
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
  if (!ready) return null;
  return (
    <>
      <Modal
        open
        title={title}
        closeLabel={copy.close}
        onClose={workflow.close}
      >
        <div
          className={
            product ? "category-editor product-editor" : "category-editor"
          }
          ref={body}
        >
          <CatalogNotice workflow={workflow} />
          {children}
        </div>
        {toast && (
          <CatalogToast
            title={toast.title}
            covered={loading || !!confirm || workflow.busy}
            dismiss={workflow.dismiss}
          />
        )}
      </Modal>
      {confirm && (
        <DeleteConfirmation
          workflow={workflow}
          target={confirm}
          close={dismiss}
        />
      )}
    </>
  );
}
