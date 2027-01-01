import { Alert, LoadingModal } from "../../design-system";
import { operationCopy as copy } from "./copy";
import type { OperationState } from "./outcome";

interface FeedbackProps {
  state: OperationState;
  retry: () => void;
  cancel: () => void;
  blocking?: boolean;
  title?: string;
  description?: string;
  recoveryContext?: string;
}

export function OperationFeedback({
  state,
  retry,
  cancel,
  blocking = false,
  title = copy.loading,
  description = copy.description,
  recoveryContext,
}: FeedbackProps) {
  const contextual = (message: string) =>
    recoveryContext ? recoveryContext + " " + message : message;
  const back = {
    open: true,
    closeLabel: copy.close,
    onClose: cancel,
    cancelLabel: copy.back,
  };
  if (blocking || state.phase === "pending")
    return <LoadingModal open title={title} description={description} />;
  switch (state.phase) {
    case "localFailure":
      return (
        <Alert
          {...back}
          title={copy.localFailure}
          description={copy.checkInput}
        />
      );
    case "recovery":
      return (
        <Alert
          {...back}
          title={state.reason === "timeout" ? copy.timeout : copy.unknown}
          description={contextual(
            state.canRetry ? copy.recovery : copy.waiting,
          )}
          cancelLabel={copy.cancel}
          action={
            state.canRetry ? { label: copy.retry, onClick: retry } : undefined
          }
        />
      );
    case "needsReconciliation":
      return state.showAlert ? (
        <Alert
          key="reconcile"
          {...back}
          title={copy.unknown}
          description={contextual(copy.reconcile)}
        />
      ) : null;
    default:
      return null;
  }
}
