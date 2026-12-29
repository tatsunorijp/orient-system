import { useState } from "react";
import { ExpandableSection, Icon, IconButton, Pagination } from "./index";

export default { title: "Navigation" };

export function Disclosure() {
  const [expanded, setExpanded] = useState(false);
  const [pinned, setPinned] = useState(false);
  return (
    <ExpandableSection
      label="Información adicional"
      expanded={expanded}
      onChange={setExpanded}
      trailing={
        <>
          2 elementos
          <IconButton
            size="small"
            aria-label="Fijar sección"
            aria-pressed={pinned}
            onClick={() => setPinned(!pinned)}
          >
            <Icon name={pinned ? "Check" : "Plus"} size={16} />
          </IconButton>
        </>
      }
    >
      <p className="p-4 text-body-small">Detalles de la sección.</p>
    </ExpandableSection>
  );
}

export function Pages() {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);
  return (
    <Pagination
      page={page}
      pageSize={size}
      pageSizes={[10, 25, 50]}
      totalItems={1234}
      onPageChange={setPage}
      onPageSizeChange={(value) => {
        setSize(value);
        setPage(1);
      }}
      labels={{
        navigation: "Paginación",
        pageSize: "Por página",
        previous: "Página anterior",
        next: "Página siguiente",
        page: (number) => "Página " + number,
      }}
    />
  );
}
