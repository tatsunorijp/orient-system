import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Tabs } from "../../../design-system";
import { useApiClient } from "../../../shared/api/context";
import { usePrivateGeneration, type roles } from "../../auth";
import { OperationFeedback } from "../../operations";
import { CategoryEditor, CategoryNotice } from "../components/CategoryEditor";
import { CategoryToast } from "../components/CategoryToast";
import { CategoriesPanel } from "../components/CategoryList";
import { catalogCopy as copy } from "../copy";
import { useCategoryWorkflow } from "../hooks/useCategoryWorkflow";
import "./catalog.css";

export function CatalogPage({ role }: { role: keyof typeof roles }) {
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
      canWrite={role === "admin" || role === "owner"}
    />
  );
}

function Catalog({ canWrite }: { canWrite: boolean }) {
  // Restore the menu default when its integration is available.
  const [selected, setSelected] = useState("categories");
  const workflow = useCategoryWorkflow(canWrite, selected === "categories");
  return (
    <div className="catalog-page grid min-w-0 gap-4">
      <h1 className="text-heading-1">{copy.products}</h1>
      <Tabs
        label={copy.sections}
        value={selected}
        onChange={setSelected}
        tabs={[
          { id: "menu", label: copy.menu, disabled: true, panel: null },
          {
            id: "products",
            label: copy.allProducts,
            disabled: true,
            panel: null,
          },
          {
            id: "categories",
            label: copy.categories,
            panel: selected === "categories" && (
              <>
                {workflow.warning && (
                  <div className="mt-4">
                    <CategoryNotice workflow={workflow} />
                  </div>
                )}
                <CategoriesPanel workflow={workflow} canWrite={canWrite} />
              </>
            ),
          },
        ]}
      />
      {workflow.editor ? (
        <CategoryEditor workflow={workflow} />
      ) : (
        workflow.toast && (
          <CategoryToast
            title={workflow.toast.title}
            covered={workflow.loading}
            dismiss={workflow.dismiss}
          />
        )
      )}
      <OperationFeedback {...workflow.operation} blocking={workflow.loading} />
    </div>
  );
}
