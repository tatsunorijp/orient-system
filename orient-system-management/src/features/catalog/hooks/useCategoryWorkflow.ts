import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { onlineManager, useQueryClient } from "@tanstack/react-query";
import {
  capturePrivateScope,
  privateKey,
  type privateQuery,
  sessionKey,
} from "../../auth";
import { useBlockingOperation, type OperationState } from "../../operations";
import { useApiClient } from "../../../shared/api/context";
import {
  categoryDetail,
  categoryList,
  useCategoryList,
  useDetail,
} from "../queries/categories";
import type { CategoryDTO } from "../api/categories";
import { categoryWrite, type CategoryIntent } from "../api/categoryWrites";
import { catalogKeys } from "../queries/keys";
import {
  cancelReads,
  categoryImpact,
  useMissingRefresh,
} from "../queries/invalidation";
import { catalogCopy as copy } from "../copy";

type Editor = {
  id?: string;
  view: boolean;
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

export function useCategoryWorkflow(
  canWrite: boolean,
  categoriesActive: boolean,
) {
  const client = useQueryClient();
  const api = useApiClient();
  const [scope] = useState(() => capturePrivateScope(client));
  const operation = useBlockingOperation();
  const { state } = operation;
  const [editor, setEditor] = useState<Editor>();
  const [action, setAction] = useState<Action>();
  const [transition, setTransition] = useState<{
    action: Action;
    id: string;
    cancelled: Promise<void>;
  }>();
  const list = useCategoryList(categoriesActive);
  const detail = useDetail(transition ? undefined : editor?.id);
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
  const repair =
    !!action &&
    (repairError || (state.phase === "succeeded" && state.commitFailed));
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
  const refreshingMissing = useMissingRefresh(
    !!detail?.missing,
    !warning && !busy,
  );
  // Operations publishes synchronously. Keep ownership through the React
  // commit that retires the old detail, then hand off to the live observers.
  const loading =
    state.phase === "pending" ||
    (!!action && state.phase === "succeeded" && !repair) ||
    !!transition ||
    repairing ||
    (list.visible && (refreshingMissing || list.query.isFetching)) ||
    !!detail?.query.isFetching;
  const checking = !!action && forbidden && !checked;
  const viewOnly = !canWrite || !!warning || checking;
  const blocked = viewOnly || busy;
  const canRepair = repair && !loading;

  // Hold the current dialog identity across native events and stale callbacks.
  const active = useRef<
    | { editor?: Editor; action?: Action; blocked: boolean; loading: boolean }
    | undefined
  >(undefined);
  useLayoutEffect(() => {
    active.current = { editor, action, blocked, loading };
    return () => {
      active.current = undefined;
    };
  }, [editor, action, blocked, loading]);

  useLayoutEffect(() => {
    if (loading || editor || !opener.current) return;
    if (document.activeElement === document.body || toast) {
      const trigger = opener.current;
      if (toast || !trigger.isConnected || trigger.matches(":disabled"))
        search.current?.focus();
      else trigger.focus();
    }
    opener.current = null;
  }, [editor, loading, toast]);

  // useDetail has unsubscribed before invalidation, including same-ID saves.
  // Never await a paused GET. The observers take over in this same render.
  useEffect(() => {
    if (!transition) return;
    const { action, cancelled } = transition;
    const { impact, intent } = action;
    let disposed = false;
    const current = () =>
      !disposed &&
      active.current?.action === action &&
      impact.scope.isCurrent();
    void cancelled
      .then(() => {
        if (!current()) return;
        impact.invalidate();
        setTransition(undefined);
        setAction(undefined);
        setToast({ title: copy.success[intent.method] });
      })
      .catch(() => {
        if (!current()) return;
        setTransition(undefined);
        confirmed.current = { action, id: transition.id };
        setEditor(undefined);
        setRepairError(true);
      });
    return () => {
      disposed = true;
    };
  }, [transition]);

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
      void admitted.impact.refresh();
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

  function finish(action: Action, id: string) {
    const cancelled = action.impact.cancel();
    confirmed.current = undefined;
    setTransition({ action, id, cancelled });
    if (action.intent.method === "DELETE") opener.current = search.current;
    setEditor(
      action.intent.method === "DELETE" ? undefined : { id, view: false },
    );
    setRepairError(false);
    pending.current = undefined;
  }

  function submit(intent: CategoryIntent) {
    if (
      blocked ||
      !editor ||
      editor.view ||
      loading ||
      active.current?.editor !== editor ||
      active.current.blocked ||
      active.current.loading ||
      active.current.action !== action ||
      !scope.isCurrent() ||
      (intent.method === "POST" ? !!editor.id : editor.id !== intent.id)
    )
      return false;
    if (intent.method !== "POST") {
      const live = client.getQueryState<CategoryDTO>(
        privateKey(client, catalogKeys.categoryDetail(intent.id)),
      );
      if (
        detail?.current?.version !== intent.expectedVersion ||
        live?.status !== "success" ||
        live.fetchStatus !== "idle" ||
        live.isInvalidated ||
        live.data?.version !== intent.expectedVersion
      )
        return false;
    }
    const impact = categoryImpact(client);
    if (impact.scope.role !== "owner" && impact.scope.role !== "admin")
      return false;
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
    return admitted;
  }

  // Only a decoded success with a failed local commit can enter this path.
  // A separate, explicit verification never settles an unknown operation.
  async function repairView() {
    if (
      !canRepair ||
      !action ||
      active.current?.action !== action ||
      active.current.loading ||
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
      await cancelReads(client, { queryKey, exact: true }, scope.signal);
      // Imperative fetchQuery can stay paused forever when started offline.
      if (!current() || !onlineManager.isOnline()) return false;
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
    list,
    detail,
    loading,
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
      if (
        !blocked &&
        !loading &&
        active.current?.action === action &&
        state.phase === "rejected"
      )
        setAction(undefined);
    },
    dismiss: useCallback(() => setToast(undefined), []),
    open(trigger: HTMLElement, id?: string) {
      if (
        busy ||
        loading ||
        !active.current ||
        active.current.loading ||
        active.current.editor ||
        editor ||
        (!id && blocked) ||
        !scope.isCurrent()
      )
        return;
      opener.current = trigger;
      setToast(undefined);
      if (!blocked) setAction(undefined);
      setEditor({ id, view: viewOnly });
    },
    close() {
      if (
        busy ||
        loading ||
        active.current?.loading ||
        active.current?.editor !== editor
      )
        return;
      setToast(undefined);
      setEditor(undefined);
      if (!blocked) setAction(undefined);
    },
  };
}

export type CategoryWorkflow = ReturnType<typeof useCategoryWorkflow>;
