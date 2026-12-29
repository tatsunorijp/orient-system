import { useState } from "react";
import { Tabs } from "../../../design-system";
import { catalogCopy as copy } from "../copy";
import "./catalog.css";

export function CatalogPage() {
  // Restore the menu default when its integration is available.
  const [selected, setSelected] = useState("categories");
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
            panel: (
              <p role="status" className="pt-5 text-body-small text-text-muted">
                {copy.unavailable}
              </p>
            ),
          },
        ]}
      />
    </div>
  );
}
