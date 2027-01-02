import { useEditorSnapshot } from "../hooks/useEditorSnapshot";
import { useRef, useState, type ChangeEvent } from "react";
import {
  Button,
  Checkbox,
  InlineAlert,
  Select,
  Switch,
  TextArea,
  TextField,
} from "../../../design-system";
import { catalogCopy as common } from "../copy";
import { productCopy as copy } from "../productCopy";
import type { CatalogWorkflow } from "../hooks/useCatalogWorkflow";
import { draftFor, validateProduct, type Draft } from "../api/productWrites";
import { isUnit, units, type ProductDTO } from "../api/products";

import { CatalogDialog, DetailStatus } from "./EditorFeedback";
import { CategoryOptionsError } from "./ProductList";
import { ProductImage } from "./ProductImage";

type Props = { workflow: CatalogWorkflow };

function ProductForm({
  workflow,
  snapshot,
  confirm,
  remove,
}: Props & { snapshot?: ProductDTO; confirm?: boolean; remove?: () => void }) {
  const [draft, setDraft] = useState(() => ({
    ...draftFor(snapshot),
    ...(!snapshot && workflow.editor?.menuDefaults),
  }));
  const [touched, setTouched] = useState<Partial<Record<keyof Draft, boolean>>>(
    {},
  );
  const [attempted, setAttempted] = useState(false);
  const view = workflow.editor?.view;
  const unavailable =
    !!snapshot && workflow.product?.current?.version !== snapshot.version;
  const disabled = !!view || unavailable || workflow.blocked || !!confirm;
  const { options } = workflow;
  const choices = options.choices;
  const { intent, errors, stockQuantity, minimumStock, unitChanged } =
    validateProduct(draft, snapshot, choices);
  const out = draft.tracked && stockQuantity === 0;
  const low =
    draft.tracked &&
    stockQuantity !== undefined &&
    stockQuantity > 0 &&
    minimumStock != null &&
    stockQuantity <= minimumStock;
  const form = useRef<HTMLFormElement>(null);
  const category = useRef<HTMLButtonElement>(null);
  function touch(key: keyof Draft) {
    setTouched((previous) => ({ ...previous, [key]: true }));
  }
  function change<K extends keyof Draft>(key: K, value: Draft[K]) {
    if (disabled) return;
    touch(key);
    if (key === "menu" && value) touch("salePrice");
    setDraft((previous) => ({
      ...previous,
      [key]: value,
      ...(["unit", "stock", "minimum", "purchasePrice"].includes(key) && {
        confirmed: false,
      }),
    }));
    workflow.clearError();
  }
  function field(
    key:
      | "name"
      | "subtitle"
      | "description"
      | "purchasePrice"
      | "salePrice"
      | "stock"
      | "minimum",
  ) {
    return {
      name: key,
      value: draft[key],
      readOnly: disabled,
      error: attempted || touched[key] ? errors[key] : undefined,
      onBlur: () => touch(key),
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        change(key, event.target.value),
    };
  }
  function save() {
    if (disabled || workflow.loading || !options.current) return;
    setAttempted(true);
    if (!intent) {
      const first = Object.keys(errors)[0];
      const input = first && form.current?.elements.namedItem(first);
      if (first === "categoryId") category.current?.focus();
      else if (input instanceof HTMLElement) input.focus();
      return;
    }
    workflow.admitProduct(intent);
  }
  function toggle(
    key: "menu" | "available" | "tracked",
    label: string,
    hint: string,
  ) {
    return (
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3 className={key === "available" ? "text-label" : "text-heading-3"}>
            {label}
          </h3>
          <p className="text-caption text-text-muted">{hint}</p>
        </div>
        <Switch
          label=""
          aria-label={label}
          checked={draft[key]}
          disabled={disabled}
          onChange={(event) => change(key, event.target.checked)}
        />
      </div>
    );
  }
  const fields = (
    <>
      <section className="product-section">
        <h3 className="border-b border-border pb-4 text-heading-3">
          {copy.principal}
        </h3>
        <TextField
          {...field("name")}
          required
          label={common.name}
          placeholder={copy.placeholder}
        />
        <TextField
          {...field("subtitle")}
          label={copy.subtitle}
          placeholder={copy.optional}
        />
        <TextArea
          {...field("description")}
          label={common.description}
          rows={2}
        />
        {view ? (
          <TextField
            readOnly
            label={common.category}
            value={snapshot?.categoryName ?? copy.uncategorized}
          />
        ) : (
          <Select
            ref={category}
            name="categoryId"
            label={common.category}
            disabled={disabled || !options.current}
            value={draft.categoryId}
            options={[{ value: "", label: copy.uncategorized }, ...choices]}
            placeholder={snapshot?.categoryName ?? copy.uncategorized}
            error={options.current ? errors.categoryId : undefined}
            onValueChange={(value) => change("categoryId", value)}
          />
        )}
        {!view && options.current && errors.categoryId && (
          <Button
            variant="secondary"
            onClick={() => void options.query.refetch()}
          >
            {copy.refreshCategories}
          </Button>
        )}
        <ProductImage
          workflow={workflow}
          imageKey={snapshot?.imageKey}
          photo={draft.photo}
          change={(photo) => change("photo", photo)}
          disabled={disabled}
        />
        <TextField
          {...field("purchasePrice")}
          inputMode="numeric"
          label={copy.purchase}
          placeholder={copy.optional}
        />
        <TextField
          {...field("salePrice")}
          inputMode="numeric"
          label={copy.price}
          required={draft.menu}
          placeholder={copy.optional}
        />
      </section>
      <section className="product-section">
        {toggle("menu", copy.statuses.menu, copy.menuHint)}
        {draft.menu || (view && snapshot?.menu) ? (
          <div className="grid gap-3 border-t border-border pt-4">
            {toggle("available", copy.manual, copy.manualHint)}
            {draft.menu && draft.available && out && (
              <InlineAlert kind="info" role="status" message={copy.hidden} />
            )}
          </div>
        ) : (
          !view && (
            <p className="text-caption text-text-muted">
              {snapshot?.menu ? copy.menuSaved : copy.menuOff}
            </p>
          )
        )}
      </section>
      <section className="product-section">
        {toggle("tracked", copy.inventory, copy.inventoryHint)}
        {draft.tracked || (view && snapshot?.inventory) ? (
          <>
            <div className="border-t border-border pt-4">
              <Select
                label={copy.unit}
                value={draft.unit}
                disabled={disabled}
                options={units.map((value) => ({
                  value,
                  label: copy.units[value][0],
                }))}
                onValueChange={(value) => {
                  if (isUnit(value)) change("unit", value);
                }}
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <TextField
                {...field("stock")}
                label={copy.quantity}
                required
                inputMode={
                  draft.unit === "unit" || draft.unit === "pair"
                    ? "numeric"
                    : "decimal"
                }
              />
              <TextField
                {...field("minimum")}
                label={copy.minimum}
                placeholder={copy.noMinimum}
                inputMode={
                  draft.unit === "unit" || draft.unit === "pair"
                    ? "numeric"
                    : "decimal"
                }
              />
            </div>
            {unitChanged && (
              <Checkbox
                name="confirmed"
                label={copy.confirmUnit}
                checked={draft.confirmed}
                disabled={disabled}
                onChange={(event) => change("confirmed", event.target.checked)}
              />
            )}
            {snapshot?.inventory &&
              !snapshot.inventory.isEnabled &&
              draft.tracked && <p className="text-caption">{copy.review}</p>}
            {(out || low) && (
              <InlineAlert
                role="status"
                kind={low ? "warning" : "error"}
                message={
                  out ? copy.statuses.out_of_stock : copy.statuses.low_stock
                }
              />
            )}
          </>
        ) : (
          !view && (
            <p className="text-caption text-text-muted">
              {snapshot?.inventory ? copy.inventorySaved : copy.inventoryOff}
            </p>
          )
        )}
      </section>
    </>
  );
  if (view) return <div className="category-form">{fields}</div>;
  return (
    <form
      ref={form}
      className="category-form"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      onKeyDown={(event) => {
        if (
          !intent &&
          event.target instanceof HTMLInputElement &&
          event.key === "Enter" &&
          !event.nativeEvent.isComposing
        ) {
          event.preventDefault();
          save();
        }
      }}
    >
      {fields}
      {(workflow.error || errors.size) && (
        <InlineAlert
          role="alert"
          kind="error"
          message={workflow.error ?? errors.size ?? common.tooLarge}
        />
      )}
      <div className="category-actions flex flex-wrap justify-end gap-3 border-t border-border">
        {snapshot && (
          <Button
            variant="danger"
            className="me-auto min-w-[110px]"
            disabled={disabled}
            onClick={remove}
          >
            {common.remove}
          </Button>
        )}
        <Button
          variant="secondary"
          className="min-w-[116px]"
          onClick={workflow.close}
        >
          {common.cancel}
        </Button>
        <Button
          type="submit"
          className="min-w-[118px]"
          disabled={!intent || disabled || !options.current}
        >
          {snapshot ? common.save : common.submit}
        </Button>
      </div>
    </form>
  );
}

function ProductDetail({
  workflow,
  confirm,
  remove,
}: Props & { confirm: boolean; remove: (row: ProductDTO) => void }) {
  const { product } = workflow;
  const snapshot = useEditorSnapshot(workflow, product);
  return (
    <>
      {product && !confirm && <DetailStatus detail={product} product />}
      {snapshot && (
        <ProductForm
          key={snapshot.version}
          workflow={workflow}
          snapshot={snapshot}
          confirm={confirm}
          remove={() => {
            if (!workflow.loading && product?.stillCurrent()) remove(snapshot);
          }}
        />
      )}
    </>
  );
}
export function ProductEditor({ workflow }: Props) {
  const { editor, product } = workflow;
  const [confirm, setConfirm] = useState<ProductDTO>();
  if (!editor) return null;
  return (
    <CatalogDialog
      product
      workflow={workflow}
      title={editor.view ? copy.view : editor.id ? copy.edit : copy.create}
      confirm={confirm}
      dismiss={() => setConfirm(undefined)}
    >
      {!editor.view && <CategoryOptionsError workflow={workflow} />}
      {editor.id ? (
        product && (
          <ProductDetail
            workflow={workflow}
            confirm={!!confirm}
            remove={setConfirm}
          />
        )
      ) : (
        <ProductForm workflow={workflow} />
      )}
    </CatalogDialog>
  );
}
