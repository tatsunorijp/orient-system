import { Children, type ReactNode } from "react";

interface TableProps {
  label: string;
  columns: readonly { label: string; align?: "start" | "center" | "end" }[];
  children?: ReactNode;
  emptyContent?: ReactNode;
}

export function Table({ label, columns, children, emptyContent }: TableProps) {
  const empty = Children.toArray(children).length === 0;
  return (
    <div data-ui="table" role="region" aria-label={label} tabIndex={0}>
      <table aria-label={label}>
        <thead>
          <tr>
            {columns.map(({ label, align }) => (
              <th key={label} scope="col" data-align={align}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {empty && emptyContent != null ? (
            <tr>
              <td colSpan={columns.length} className="text-center">
                {emptyContent}
              </td>
            </tr>
          ) : (
            children
          )}
        </tbody>
      </table>
    </div>
  );
}
