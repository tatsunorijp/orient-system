import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  capturePrivateScope,
  privateKey,
  type privateQuery,
  sessionKey,
} from "../../auth";
import { useBlockingOperation, type OperationState } from "../../operations";
import { useApiClient } from "../../../shared/api/context";
import { categoryDetail, categoryList } from "../queries/categories";
import type { CategoryDTO } from "../api/categories";
import { categoryWrite, type CategoryIntent } from "../api/categoryWrites";
import { catalogKeys } from "../queries/keys";
import { categoryImpact } from "../queries/invalidation";
import { catalogCopy as copy } from "../copy";

type Editor = {
  id?: string;
  view: boolean;
  transition?: {
    impact: ReturnType<typeof categoryImpact>;
    cancelled: Promise<void>;
  };
};
type Action = {
  intent: CategoryIntent;
  impact: ReturnType<typeof categoryImpact>;
};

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
  const api = useApiClient();
  const [scope] = useState(() => capturePrivateScope(client));
  const operation = useBlockingOperation();
  const { state } = operation;
  const [editor, setEditor] = useState<Editor>();
  const [action, setAction] = useState<Action>();
  const [stale, setStale] = useState(false);
  const [repairing, setRepairing] = useState(false);
  const [repairError, setRepairError] = useState(false);
  const confirmed = useRef<{ action: Action; id: string } | undefined>(
    undefined,
  );
  const verifying = useRef(false);
  const [checked, setChecked] = useState(false);
  const [toast, setToast] = useState<{ title: string }>();
  const search = useRef<HTMLInputElement>(null);
  const searchRef = useCallback((node: HTMLInputElement | null) => {
    search.current = node;
  }, []);
  const opener = useRef<HTMLElement | null>(null);
  const pending = useRef<Action | undefined>(undefined);
  const uncertain = state.phase === "needsReconciliation";
  const repair = state.phase === "succeeded" && state.commitFailed;
  const conflict =
    state.phase === "rejected" &&
    ["VERSION_CONFLICT", "CATALOG_CONFLICT", "NOT_FOUND"].includes(state.code);
  const warning = uncertain
    ? copy.uncertain
    : repair
      ? copy.repair
      : stale || conflict
        ? copy.conflict
        : undefined;
  const forbidden =
    (state.phase === "rejected" && state.code === "FORBIDDEN") ||
    (state.phase === "needsReconciliation" && state.reason === "FORBIDDEN");
  const busy =
    state.phase === "pending" ||
    state.phase === "recovery" ||
    state.phase === "localFailure";
  const checking = !!action && forbidden && !checked;
  const viewOnly = !canWrite || !!warning || checking;
  const blocked = viewOnly || busy;
  const canRepair = !!action && repair && !repairing;

  // Hold the current dialog identity across native events and stale callbacks.
  const active = useRef<
    { editor?: Editor; action?: Action; blocked: boolean } | undefined
  >(undefined);
  useLayoutEffect(() => {
    active.current = { editor, action, blocked };
    return () => {
      active.current = undefined;
    };
  }, [editor, action, blocked]);

  useLayoutEffect(() => {
    if (editor || !opener.current) return;
    if (document.activeElement === document.body || toast) {
      const trigger = opener.current;
      if (toast || !trigger.isConnected || trigger.matches(":disabled"))
        search.current?.focus();
      else trigger.focus();
    }
    opener.current = null;
  }, [editor, toast]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(undefined), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Retire the old observer before invalidating. A same-ID PATCH then has
  // exactly one new detail observer and never seeds it from the response.
  useEffect(() => {
    if (!editor?.transition) return;
    const { impact, cancelled } = editor.transition;
    impact.refresh(cancelled, () => {
      if (active.current?.editor === editor && impact.scope.isCurrent())
        setEditor({ id: editor.id, view: false });
    });
  }, [editor]);

  useEffect(() => {
    if (state.phase === "pending" || state.phase === "recovery") return;
    const admitted = pending.current;
    if (!admitted || admitted !== action) return;
    pending.current = undefined;
    if (!admitted.impact.scope.isCurrent()) return;
    if (
      conflict ||
      uncertain ||
      repair ||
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
  }, [action, client, forbidden, conflict, uncertain, repair, state]);

  function finish({ intent, impact }: Action, id: string) {
    if (intent.method === "DELETE") {
      impact.refresh();
      setEditor(undefined);
    } else {
      const cancelled = impact.cancel();
      setEditor({ id, view: false, transition: { impact, cancelled } });
    }
    confirmed.current = undefined;
    setToast({ title: copy.success[intent.method] });
    setAction(undefined);
    pending.current = undefined;
  }

  function submit(intent: CategoryIntent) {
    if (
      blocked ||
      !editor ||
      editor.view ||
      editor.transition ||
      active.current?.editor !== editor ||
      active.current.blocked ||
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
      categoryWrite(intent, (result) => {
        // Keep the correlated target even if the local transition throws.
        const id = intent.method === "POST" ? result?.id : intent.id;
        if (!id) throw Error("Missing confirmed category ID");
        confirmed.current = { action: next, id };
        finish(next, id);
        return undefined;
      }),
    );
    if (admitted) {
      setToast(undefined);
      setRepairError(false);
      pending.current = next;
      setChecked(false);
      setAction(next);
    }
  }

  // Only a decoded success with a failed local commit can enter this path.
  // A separate, explicit verification never settles an unknown operation.
  async function repairView() {
    if (
      !canRepair ||
      !action ||
      active.current?.action !== action ||
      !action.impact.scope.isCurrent() ||
      verifying.current ||
      confirmed.current?.action !== action ||
      active.current.editor !== editor
    )
      return;
    const { id } = confirmed.current;
    verifying.current = true;
    const current = () =>
      active.current?.action === action &&
      active.current.editor === editor &&
      action.impact.scope.isCurrent();
    async function verify<T>(target: ReturnType<typeof privateQuery<T>>) {
      const { queryKey } = target;
      await client.cancelQueries({ queryKey, exact: true });
      if (!current()) return false;
      const before = client.getQueryState(queryKey)?.dataUpdateCount ?? 0;
      await client.fetchQuery({ ...target, staleTime: 0 });
      if (!current()) return false;
      const verified = client.getQueryState(queryKey);
      return (
        verified?.status === "success" &&
        !verified.isInvalidated &&
        verified.fetchStatus === "idle" &&
        verified.dataUpdateCount > before
      );
    }
    setRepairing(true);
    setRepairError(false);
    try {
      const verified =
        action.intent.method === "DELETE"
          ? await verify(categoryList(client, api, {}))
          : await verify(categoryDetail(client, api, id));
      if (!current()) return;
      if (!verified) {
        setRepairError(true);
        return;
      }
      finish(action, id);
      active.current.action = undefined;
      operation.resolveReconciliation();
    } catch {
      if (current()) setRepairError(true);
    } finally {
      verifying.current = false;
      if (active.current && scope.isCurrent()) setRepairing(false);
    }
  }

  return {
    operation,
    editor,
    searchRef,
    warning,
    blocked,
    busy,
    viewOnly,
    repair,
    repairing,
    repairError,
    repairView,
    toast,
    submit,
    markStale: useCallback(() => setStale(true), []),
    error:
      action && !warning && state.phase === "rejected"
        ? rejectionMessage(state.code)
        : undefined,
    clearError() {
      if (!blocked) setAction(undefined);
    },
    dismiss: () => setToast(undefined),
    open(trigger: HTMLElement, id?: string) {
      if (busy || editor || (!id && blocked) || !scope.isCurrent()) return;
      opener.current = trigger;
      setToast(undefined);
      if (!blocked) setAction(undefined);
      setEditor({ id, view: viewOnly });
    },
    close() {
      if (busy) return;
      setToast(undefined);
      setEditor(undefined);
      if (!blocked) setAction(undefined);
    },
  };
}

export type CategoryWorkflow = ReturnType<typeof useCategoryWorkflow>;
