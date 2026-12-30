import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { capturePrivateScope, privateKey, sessionKey } from "../../auth";
import { useBlockingOperation, type OperationState } from "../../operations";
import type { CategoryDTO } from "../api/categories";
import { categoryWrite, type CategoryIntent } from "../api/categoryWrites";
import { catalogKeys } from "../queries/keys";
import { categoryImpact } from "../queries/invalidation";
import { catalogCopy as copy } from "../copy";

type Editor = { id?: string; reviewed?: CategoryDTO };
type Action = {
  intent: CategoryIntent;
  impact: ReturnType<typeof categoryImpact>;
};
export type Review = {
  kind: "conflict" | "uncertain" | "repair";
  intent: CategoryIntent;
};

function reviewKind(state: OperationState): Review["kind"] | undefined {
  if (state.phase === "needsReconciliation") return "uncertain";
  if (state.phase === "succeeded" && state.commitFailed) return "repair";
  if (
    state.phase === "rejected" &&
    ["VERSION_CONFLICT", "CATALOG_CONFLICT", "NOT_FOUND"].includes(state.code)
  )
    return "conflict";
}

function rejectionMessage(
  code: Extract<OperationState, { phase: "rejected" }>["code"],
) {
  switch (code) {
    case "CATEGORY_NAME_CONFLICT":
      return copy.duplicate;
    case "FORBIDDEN":
      return copy.forbidden;
    case "CSRF_INVALID":
      return copy.csrf;
    case "FILE_TOO_LARGE":
      return copy.tooLarge;
    case "VALIDATION_ERROR":
      return copy.validation;
    default:
      return copy.rejected;
  }
}

export function useCategoryWorkflow(canWrite: boolean) {
  const client = useQueryClient();
  const [scope] = useState(() => capturePrivateScope(client));
  const operation = useBlockingOperation();
  const { state } = operation;
  const [editor, setEditor] = useState<Editor>();
  const [action, setAction] = useState<Action>();
  const [reviewing, setReviewing] = useState(false);
  const [checked, setChecked] = useState(false);
  const [toast, setToast] = useState<{ title: string }>();
  const search = useRef<HTMLInputElement>(null);
  const searchRef = useCallback((node: HTMLInputElement | null) => {
    search.current = node;
  }, []);
  const opener = useRef<HTMLElement | null>(null);
  const pending = useRef<Action | undefined>(undefined);
  const kind = reviewKind(state);
  const review = action && kind && { kind, intent: action.intent };
  const forbidden =
    (state.phase === "rejected" && state.code === "FORBIDDEN") ||
    (state.phase === "needsReconciliation" && state.reason === "FORBIDDEN");
  const busy =
    state.phase === "pending" ||
    state.phase === "recovery" ||
    state.phase === "localFailure";
  const checking = !!action && forbidden && !checked;
  const blocked = !canWrite || busy || !!review || checking;

  // Hold the current dialog identity across native events and stale callbacks.
  const active = useRef<{ editor?: Editor; action?: Action } | undefined>(
    undefined,
  );
  useLayoutEffect(() => {
    active.current = { editor, action };
    return () => {
      active.current = undefined;
    };
  }, [editor, action]);

  useLayoutEffect(() => {
    if (editor || reviewing || !opener.current) return;
    if (document.activeElement === document.body || toast) {
      const trigger = opener.current;
      if (toast || !trigger.isConnected || trigger.matches(":disabled"))
        search.current?.focus();
      else trigger.focus();
    }
    opener.current = null;
  }, [editor, reviewing, toast]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    if (state.phase === "pending" || state.phase === "recovery") return;
    const admitted = pending.current;
    if (!admitted || admitted !== action) return;
    pending.current = undefined;
    if (!admitted.impact.scope.isCurrent()) return;
    if (
      kind ||
      (state.phase === "rejected" && state.code === "CATEGORY_NAME_CONFLICT")
    )
      admitted.impact.refresh();
    if (forbidden) {
      void client
        .refetchQueries(
          { queryKey: sessionKey, exact: true, type: "active" },
          { throwOnError: true },
        )
        .then(() => {
          if (
            active.current?.action === admitted &&
            admitted.impact.scope.isCurrent()
          )
            setChecked(true);
        })
        .catch(() => {
          /* SessionGuard owns failed access checks. */
        });
    }
  }, [action, client, forbidden, kind, state]);

  function submit(intent: CategoryIntent) {
    if (
      blocked ||
      !editor ||
      active.current?.editor !== editor ||
      active.current.action !== action ||
      !scope.isCurrent() ||
      (intent.method === "POST" ? !!editor.id : editor.id !== intent.id)
    )
      return;
    if (intent.method !== "POST") {
      const detail = client.getQueryState<CategoryDTO>(
        privateKey(client, catalogKeys.categoryDetail(intent.id)),
      );
      if (
        detail?.status !== "success" ||
        detail.fetchStatus !== "idle" ||
        detail.isInvalidated ||
        detail.data?.version !== intent.expectedVersion
      )
        return;
    }
    const impact = categoryImpact(client);
    if (impact.scope.role !== "owner" && impact.scope.role !== "admin") return;
    const next = { intent, impact };
    const admitted = operation.submit(
      categoryWrite(intent, () => {
        impact.refresh();
        setToast({ title: copy.success[intent.method] });
        setEditor(undefined);
        setAction(undefined);
        pending.current = undefined;
        return undefined;
      }),
    );
    if (admitted) {
      pending.current = next;
      setChecked(false);
      setAction(next);
    }
  }

  function resolve(current?: CategoryDTO) {
    if (
      !review ||
      !reviewing ||
      !action ||
      active.current?.action !== action ||
      !action.impact.scope.isCurrent() ||
      checking
    )
      return;
    // Consume the admitted action before another callback can reuse this render.
    active.current.action = undefined;
    if (review.kind !== "conflict") operation.resolveReconciliation();
    setReviewing(false);
    setAction(undefined);
    setChecked(false);
    if (
      review.kind === "conflict" &&
      editor &&
      (review.intent.method === "POST" || current)
    )
      setEditor({ ...editor, reviewed: current });
    else setEditor(undefined);
    // The write may have committed after the refresh on entry into review.
    action.impact.refresh();
  }

  return {
    operation,
    editor,
    searchRef,
    review,
    reviewing,
    blocked,
    checking,
    toast,
    submit,
    resolve,
    error:
      action && !review && state.phase === "rejected"
        ? rejectionMessage(state.code)
        : undefined,
    clearError() {
      if (!review && !blocked) setAction(undefined);
    },
    dismiss: () => setToast(undefined),
    open(trigger: HTMLElement, id?: string) {
      if (blocked || editor || !scope.isCurrent()) return;
      opener.current = trigger;
      setToast(undefined);
      setAction(undefined);
      setEditor({ id });
    },
    adopt(current?: CategoryDTO) {
      if (editor && current && !blocked && editor.id === current.id)
        setEditor({ ...editor, reviewed: current });
    },
    close() {
      if (busy) return;
      setEditor(undefined);
      if (!review && !blocked) setAction(undefined);
    },
    startReview(trigger: HTMLElement) {
      if (
        !review ||
        !scope.isCurrent() ||
        checking ||
        active.current?.action !== action
      )
        return;
      const { intent } = review;
      const target =
        intent.method === "POST"
          ? catalogKeys.categoryList({ q: intent.name })
          : catalogKeys.categoryDetail(intent.id);
      // The review observer must not inherit a request from before this inspection.
      const queryKey = privateKey(client, target);
      if (client.isFetching({ queryKey, exact: true }))
        void client.cancelQueries({ queryKey, exact: true });
      if (!editor) opener.current = trigger;
      setReviewing(true);
    },
    closeReview: () => setReviewing(false),
  };
}

export type CategoryWorkflow = ReturnType<typeof useCategoryWorkflow>;
