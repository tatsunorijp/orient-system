import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { MenuPanel } from "../components/MenuPanel";
import { menuCopy } from "../menuCopy";
import { Alert, Tabs } from "../../../design-system";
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
import {
  useCatalogWorkflow,
  type CatalogTab,
} from "../hooks/useCatalogWorkflow";
import { PreviewProvider } from "../hooks/previews";
import "./catalog.css";

const tabs = [
  ["menu", copy.menu],
  ["products", copy.allProducts],
  ["categories", copy.categories],
] as const;
export function CatalogPage({ role }: { role: keyof typeof roles }) {
  const [selected, setSelected] = useState<CatalogTab>("menu");
  const api = useApiClient();
  const client = useQueryClient();
  const generation = usePrivateGeneration(client);
  const [installation, setInstallation] = useState({ api, client, epoch: 0 });
  if (installation.api !== api || installation.client !== client)
    setInstallation({ api, client, epoch: installation.epoch + 1 });
  if (generation === undefined) return null;
  return (
    <PreviewProvider key={[installation.epoch, generation, role].join(":")}>
      <Catalog
        selected={selected}
        setSelected={setSelected}
        canWrite={role === "admin" || role === "owner"}
      />
    </PreviewProvider>
  );
}

function Catalog({
  canWrite,
  selected,
  setSelected,
}: {
  canWrite: boolean;
  selected: CatalogTab;
  setSelected: (id: CatalogTab) => void;
}) {
  const workflow = useCatalogWorkflow(canWrite, selected);
  return (
    <div className="catalog-page grid min-w-0 gap-4">
      <h1 className="text-heading-1">{copy.products}</h1>
      <Tabs
        label={copy.sections}
        value={selected}
        onChange={(value) => {
          const tab = tabs.find(([id]) => id === value);
          if (
            tab &&
            !workflow.draft &&
            !workflow.editor &&
            !workflow.busy &&
            !workflow.repair &&
            value !== selected
          ) {
            workflow.dismiss();
            workflow.clearError();
            setSelected(tab[0]);
          }
        }}
        tabs={tabs.map(([id, label]) => ({
          id,
          label,
          disabled: !!workflow.draft && id !== "menu",
          panel: selected === id && (
            <>
              {(workflow.warning || workflow.cleanupWarning) && (
                <div className="mt-4">
                  <CatalogNotice workflow={workflow} />
                </div>
              )}
              {id === "menu" ? (
                <MenuPanel workflow={workflow} canWrite={canWrite} />
              ) : id === "products" ? (
                <ProductsPanel workflow={workflow} canWrite={canWrite} />
              ) : (
                <CategoriesPanel workflow={workflow} canWrite={canWrite} />
              )}
            </>
          ),
        }))}
      />
      {workflow.editor ? (
        workflow.editor.resource === "product" ? (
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
      {workflow.capacity && !workflow.loading && (
        <Alert
          open
          title={menuCopy.capacity}
          description={workflow.capacity}
          closeLabel={copy.close}
          onClose={workflow.dismissCapacity}
          action={{ label: menuCopy.ok, onClick: workflow.dismissCapacity }}
        />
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
