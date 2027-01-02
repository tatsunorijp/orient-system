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
  productDetail,
  productList,
  useOptions,
  useProductList,
} from "../queries/catalog";
import type { CategoryDTO } from "../api/categories";
import { categoryWrite, type CategoryIntent } from "../api/categoryWrites";
import { catalogKeys } from "../queries/keys";
import {
  cancelReads,
  catalogImpact,
  useMissingRefresh,
} from "../queries/invalidation";
import { catalogCopy as copy } from "../copy";
import { productCopy } from "../productCopy";
import { productWrite, type ProductIntent } from "../api/productWrites";
import { deleteImage, uploadImage } from "../api/media";
import type { ProductDTO } from "../api/products";

type Editor = {
  id?: string;
  view: boolean;
};
type Action = {
  resource: "category" | "product" | "availability";
  method: ProductIntent["method"];
  impact: ReturnType<typeof catalogImpact>;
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

export function useCatalogWorkflow(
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
  const products = useProductList(!categoriesActive);
  const options = useOptions(!categoriesActive);
  const id = transition ? undefined : editor?.id;
  const detail = useDetail(categoryDetail, categoriesActive ? id : undefined);
  const product = useDetail(productDetail, categoriesActive ? undefined : id);
  const [staged, setStaged] = useState<{ file: Blob; key: string }>();
  const [stage, setStage] = useState<"upload" | "save" | "cleanup">("save");
  const [prepareError, setPrepareError] = useState<string>();
  const [cleanupWarning, setCleanupWarning] = useState<string>();
  const [displaced, setDisplaced] = useState<{
    key: string;
    result: ProductDTO;
  }>();
  const [preparing, setPreparing] = useState(false);
  const visibleList = categoriesActive ? list : products;
  const currentDetail = categoriesActive ? detail : product;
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
    stage === "save" &&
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
    !!currentDetail?.missing,
    !warning && !busy,
    !categoriesActive,
  );
  // Operations publishes synchronously. Keep ownership through the React
  // commit that retires the old detail, then hand off to the live observers.
  const loading =
    state.phase === "pending" ||
    (!!action && state.phase === "succeeded" && !repair) ||
    !!transition ||
    repairing ||
    preparing ||
    (!!displaced && !repair) ||
    (!categoriesActive && options.query.isFetching) ||
    (visibleList.visible &&
      (refreshingMissing || visibleList.query.isFetching)) ||
    !!currentDetail?.query.isFetching;
  const checking = !!action && forbidden && !checked;
  const viewOnly = !canWrite || !!warning || checking;
  const blocked = viewOnly || busy;
  const canRepair = repair && !loading;

  // Hold the current dialog identity across native events and stale callbacks.
  const active = useRef<
    | {
        categoriesActive: boolean;
        productFilters: typeof products.filters;
        productSearch: string;
        editor?: Editor;
        action?: Action;
        blocked: boolean;
        loading: boolean;
      }
    | undefined
  >(undefined);
  useLayoutEffect(() => {
    active.current = {
      categoriesActive,
      editor,
      action,
      blocked,
      loading,
      productFilters: products.filters,
      productSearch: products.input,
    };
    return () => {
      active.current = undefined;
    };
  }, [
    categoriesActive,
    editor,
    action,
    blocked,
    loading,
    products.filters,
    products.input,
  ]);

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
    const { impact, resource, method } = action;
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
        setToast({
          title:
            resource === "availability"
              ? productCopy.toggled
              : resource === "product"
                ? productCopy.success[method]
                : copy.success[method],
        });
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
    if (
      state.phase === "pending" ||
      state.phase === "recovery" ||
      (state.phase === "succeeded" && !state.commitFailed)
    )
      return;
    const admitted = pending.current;
    if (!admitted || admitted !== action) return;
    pending.current = undefined;
    if (!admitted.impact.scope.isCurrent()) return;
    if (
      conflict ||
      (uncertain && stage === "save") ||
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
  }, [action, client, forbidden, conflict, uncertain, repair, state, stage]);

  function finish(action: Action, id: string) {
    const cancelled = action.impact.cancel();
    confirmed.current = undefined;
    setTransition({ action, id, cancelled });
    const inline = action.resource === "availability";
    if (action.method === "DELETE") opener.current = search.current;
    setEditor(
      action.method === "DELETE" || inline ? undefined : { id, view: false },
    );
    setRepairError(false);
    pending.current = undefined;
  }

  function record(next: Action, stage: "upload" | "save") {
    pending.current = next;
    setStage(stage);
    setPrepareError(undefined);
    setCleanupWarning(undefined);
    setToast(undefined);
    setRepairError(false);
    setChecked(false);
    setAction(next);
  }

  function submit(intent: CategoryIntent) {
    if (
      !categoriesActive ||
      !active.current?.categoriesActive ||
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
    const impact = catalogImpact(client, "categories");
    if (impact.scope.role !== "owner" && impact.scope.role !== "admin")
      return false;
    const next: Action = {
      resource: "category",
      method: intent.method,
      impact,
    };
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
    if (admitted) record(next, "save");
    return admitted;
  }

  function liveProduct(intent: ProductIntent) {
    if (
      !scope.isCurrent() ||
      !canWrite ||
      capturePrivateScope(client).role === "user" ||
      active.current?.categoriesActive !== false ||
      active.current.editor !== editor
    )
      return false;
    if (intent.inline) {
      const live = client.getQueryState(products.key);
      return (
        intent.method === "PATCH" &&
        active.current.productFilters === products.filters &&
        active.current.productSearch === products.input &&
        products.current &&
        products.visible &&
        !editor &&
        live?.status === "success" &&
        live.fetchStatus === "idle" &&
        !live.isInvalidated &&
        live.data === products.query.data &&
        live.data?.data.some(
          (row) =>
            row.id === intent.id &&
            row.version === intent.expectedVersion &&
            row.imageKey === intent.oldKey &&
            row.menu?.isEnabled &&
            !row.menu.isAvailable === intent.changes.menu?.isAvailable,
        )
      );
    }
    if (!editor || editor.view) return false;
    if (intent.method !== "DELETE") {
      const selected =
        intent.changes.categoryId === undefined && intent.method === "PATCH"
          ? product?.current?.categoryId
          : intent.changes.categoryId;
      const choices = client.getQueryState<{ value: string }[]>(
        privateKey(client, catalogKeys.options),
      );
      if (
        choices?.status !== "success" ||
        choices.fetchStatus !== "idle" ||
        choices.isInvalidated ||
        !choices.data ||
        (selected && !choices.data.some((item) => item.value === selected))
      )
        return false;
    }
    if (intent.method === "POST") return !editor.id;
    const live = client.getQueryState<ProductDTO>(
      privateKey(client, catalogKeys.productDetail(intent.id)),
    );
    return (
      editor.id === intent.id &&
      product?.current?.version === intent.expectedVersion &&
      live?.status === "success" &&
      live.fetchStatus === "idle" &&
      !live.isInvalidated &&
      live.data?.version === intent.expectedVersion &&
      (intent.method === "DELETE" || live.data.imageKey === intent.oldKey)
    );
  }

  function admitProduct(intent: ProductIntent) {
    if (
      blocked ||
      loading ||
      active.current?.blocked ||
      active.current?.loading ||
      active.current?.action !== action ||
      !liveProduct(intent)
    )
      return false;
    const impact = catalogImpact(
      client,
      intent.inline ? "availability" : "products",
    );
    if (impact.scope.role !== "owner" && impact.scope.role !== "admin")
      return false;
    const next: Action = {
      resource: intent.inline ? "availability" : "product",
      method: intent.method,
      impact,
    };
    function save(key?: string) {
      return operation.submit(
        productWrite(intent, api.apiBaseUrl, key, (result) => {
          const id = intent.method === "POST" ? result?.id : intent.id;
          if (!id) throw Error("Missing product ID");
          confirmed.current = { action: next, id };
          setStaged(undefined);
          if (
            intent.method === "PATCH" &&
            !intent.inline &&
            intent.oldKey &&
            result &&
            result.version === intent.expectedVersion + 1 &&
            result.imageKey !== intent.oldKey &&
            result.imageKey === (key ?? intent.changes.imageKey)
          )
            setDisplaced({ key: intent.oldKey, result });
          finish(next, id);
          return undefined;
        }),
      );
    }
    const file = intent.photo;
    const upload = file && staged?.file !== file;
    const admitted = upload
      ? operation.submit(
          uploadImage(file, api.apiBaseUrl, (key) => {
            setStaged({ file, key });
            // Operations releases the upload owner after this synchronous commit.
            // The action holds the blocker until product admission or safe refusal.
            queueMicrotask(() => {
              if (
                !impact.scope.isCurrent() ||
                !active.current ||
                pending.current !== next
              )
                return;
              if (liveProduct(intent) && save(key)) {
                setStage("save");
                return;
              }
              pending.current = undefined;
              setAction(undefined);
              setPrepareError(productCopy.validation);
            });
            return undefined;
          }),
        )
      : save(file ? staged?.key : undefined);
    if (admitted) record(next, upload ? "upload" : "save");
    return admitted;
  }

  const dispatch = operation.submit;
  const cleanup = useCallback(
    (key: string) => {
      if (
        !canWrite ||
        !scope.isCurrent() ||
        !active.current ||
        active.current.blocked ||
        capturePrivateScope(client).role === "user"
      )
        return false;
      const impact = catalogImpact(client, catalogKeys.preview(key));
      const admitted = dispatch(
        deleteImage(key, () => {
          void impact.refresh();
          return undefined;
        }),
      );
      if (admitted) {
        setStage("cleanup");
        setCleanupWarning(undefined);
        setAction(undefined);
        setStaged(undefined);
      }
      return admitted;
    },
    [canWrite, scope, client, dispatch],
  );

  // A replay can describe an obsolete association. Only a fresh detail for
  // that exact version and replacement permits retirement of the old key.
  useEffect(() => {
    if (
      !displaced ||
      transition ||
      action ||
      repair ||
      product?.query.isFetching
    )
      return;
    let disposed = false;
    queueMicrotask(() => {
      if (disposed || !scope.isCurrent()) return;
      const { key, result } = displaced;
      const fresh = product?.current;
      if (
        !fresh ||
        !product.stillCurrent() ||
        fresh.id !== result.id ||
        fresh.version !== result.version ||
        fresh.imageKey !== result.imageKey ||
        !cleanup(key)
      )
        setCleanupWarning(productCopy.cleanup);
      setDisplaced(undefined);
    });
    return () => {
      disposed = true;
    };
  }, [action, cleanup, displaced, product, repair, scope, transition]);

  function discard(afterPreparation = false) {
    if (!staged)
      return (
        active.current?.editor === editor &&
        scope.isCurrent() &&
        !!active.current &&
        !active.current.blocked
      );
    if (
      blocked ||
      loading ||
      active.current?.editor !== editor ||
      active.current?.action !== action ||
      (!afterPreparation && active.current?.loading)
    )
      return false;
    return cleanup(staged.key);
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
        action.resource !== "category"
          ? action.method === "DELETE" || action.resource === "availability"
            ? await verify(productList(client, api, {}))
            : await verify(productDetail(client, api, id))
          : action.method === "DELETE"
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
    preparing,
    list,
    products,
    options,
    product,
    admitProduct,
    discard,
    setPreparing,
    recoveryContext:
      stage === "cleanup"
        ? productCopy.cleanupRecovery
        : stage === "upload"
          ? productCopy.uploadRecovery
          : undefined,
    cleanupWarning:
      stage === "cleanup" &&
      (state.phase === "rejected" ||
        state.phase === "needsReconciliation" ||
        state.phase === "localFailure")
        ? state.phase === "rejected" && state.code === "MEDIA_IN_USE"
          ? productCopy.inUse
          : productCopy.cleanup
        : cleanupWarning,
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
      prepareError ??
      (action && !warning && state.phase === "rejected"
        ? state.code === "VALIDATION_ERROR" && action.resource !== "category"
          ? stage === "upload"
            ? productCopy.uploadError
            : productCopy.validation
          : rejectionMessage(state.code)
        : undefined),
    clearError() {
      setPrepareError(undefined);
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
        active.current?.categoriesActive !== categoriesActive ||
        active.current.loading ||
        active.current.editor ||
        editor ||
        (!id && blocked) ||
        !scope.isCurrent()
      )
        return;
      opener.current = trigger;
      setPrepareError(undefined);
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
      if (staged && !blocked && !discard()) return;
      setStaged(undefined);
      setPrepareError(undefined);
      setToast(undefined);
      setEditor(undefined);
      if (!blocked) setAction(undefined);
    },
  };
}

export type CatalogWorkflow = ReturnType<typeof useCatalogWorkflow>;
