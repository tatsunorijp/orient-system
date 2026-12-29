import { useState } from "react";
import { Table, Icon, IconButton } from "./index";

export default { title: "Table" };

const columns = [
  { label: "Nombre" },
  { label: "Descripción" },
  { label: "Cantidad", align: "end" },
  { label: "Acción", align: "center" },
] as const;

export function Rows() {
  const [marked, setMarked] = useState(false);
  return (
    <Table label="Elementos" columns={columns}>
      <tr>
        <th scope="row" className="text-label text-start">
          Muestra
        </th>
        <td className="text-text-muted">
          Una descripción que puede ocupar varias líneas en pantallas pequeñas.
        </td>
        <td className="text-end">24</td>
        <td className="text-center">
          <IconButton
            size="small"
            aria-label="Marcar muestra"
            aria-pressed={marked}
            onClick={() => setMarked(!marked)}
          >
            <Icon name={marked ? "Check" : "Plus"} size={16} />
          </IconButton>
        </td>
      </tr>
      <tr>
        <th scope="row" className="text-label text-start">
          Referencia
        </th>
        <td className="text-text-muted">Texto breve</td>
        <td className="text-end">8</td>
        <td />
      </tr>
    </Table>
  );
}

export function Empty() {
  return (
    <Table
      label="Elementos"
      columns={columns}
      emptyContent="No hay elementos."
    />
  );
}
