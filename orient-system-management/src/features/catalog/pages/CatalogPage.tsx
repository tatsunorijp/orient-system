import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Tabs } from "../../../design-system";
import { useApiClient } from "../../../shared/api/context";
import { usePrivateGeneration, type roles } from "../../auth";
import { OperationFeedback } from "../../operations";
import { ProductEditor } from "../components/ProductEditor";
import { ProductsPanel } from "../components/ProductList";
import { CatalogNotice } from "../components/EditorFeedback";
import { CategoryEditor } from "../components/CategoryEditor";
import { CatalogToast } from "../components/CatalogToast";
import { CategoriesPanel } from "../components/CategoryList";
import { productCopy } from "../productCopy";
import { catalogCopy as copy } from "../copy";
import { useCatalogWorkflow } from "../hooks/useCatalogWorkflow";
import "./catalog.css";

export function CatalogPage({ role }: { role: keyof typeof roles }) {
  const [selected, setSelected] = useState("products");
  const api = useApiClient();
  const client = useQueryClient();
  const generation = usePrivateGeneration(client);
  const [installation, setInstallation] = useState({ api, client, epoch: 0 });
  if (installation.api !== api || installation.client !== client)
    setInstallation({ api, client, epoch: installation.epoch + 1 });
  if (generation === undefined) return null;
  return (
    <Catalog
      key={[installation.epoch, generation, role].join(":")}
      selected={selected}
      setSelected={setSelected}
      canWrite={role === "admin" || role === "owner"}
    />
  );
}

function Catalog({
  canWrite,
  selected,
  setSelected,
}: {
  canWrite: boolean;
  selected: string;
  setSelected: (id: string) => void;
}) {
  const workflow = useCatalogWorkflow(canWrite, selected === "categories");
  return (
    <div className="catalog-page grid min-w-0 gap-4">
      <h1 className="text-heading-1">{copy.products}</h1>
      <Tabs
        label={copy.sections}
        value={selected}
        onChange={(value) => {
          if (
            !workflow.editor &&
            !workflow.busy &&
            !workflow.repair &&
            value !== selected
          ) {
            workflow.dismiss();
            workflow.clearError();
            setSelected(value);
          }
        }}
        tabs={[
          { id: "menu", label: copy.menu, disabled: true, panel: null },
          {
            id: "products",
            label: copy.allProducts,
            panel: selected === "products" && (
              <>
                {(workflow.warning || workflow.cleanupWarning) && (
                  <div className="mt-4">
                    <CatalogNotice workflow={workflow} />
                  </div>
                )}
                <ProductsPanel workflow={workflow} canWrite={canWrite} />
              </>
            ),
          },
          {
            id: "categories",
            label: copy.categories,
            panel: selected === "categories" && (
              <>
                {workflow.warning && (
                  <div className="mt-4">
                    <CatalogNotice workflow={workflow} />
                  </div>
                )}
                <CategoriesPanel workflow={workflow} canWrite={canWrite} />
              </>
            ),
          },
        ]}
      />
      {workflow.editor ? (
        selected === "products" ? (
          <ProductEditor workflow={workflow} />
        ) : (
          <CategoryEditor workflow={workflow} />
        )
      ) : (
        workflow.toast && (
          <CatalogToast
            title={workflow.toast.title}
            covered={workflow.loading}
            dismiss={workflow.dismiss}
          />
        )
      )}
      <OperationFeedback
        {...workflow.operation}
        title={workflow.preparing ? productCopy.processing : undefined}
        recoveryContext={workflow.recoveryContext}
        blocking={workflow.loading}
      />
    </div>
  );
}
