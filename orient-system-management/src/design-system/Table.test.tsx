import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Table, Button } from "./index";

test("retains scoped headers, native body content and a spanning empty slot", () => {
  const action = vi.fn();
  const props = {
    label: "Entries",
    columns: [{ label: "Name" }, { label: "Action", align: "center" }],
    emptyContent: "No entries.",
  } as const;
  const { rerender } = render(<Table {...props}>{[]}</Table>);
  expect(screen.getByRole("region", { name: "Entries" })).toContainElement(
    screen.getByRole("table", { name: "Entries" }),
  );
  expect(screen.getByRole("cell", { name: "No entries." })).toHaveAttribute(
    "colspan",
    "2",
  );
  for (const header of screen.getAllByRole("columnheader")) {
    expect(header).toHaveAttribute("scope", "col");
  }
  rerender(
    <Table {...props}>
      <tr>
        <th scope="row">Sample</th>
        <td>
          <Button onClick={action}>Choose</Button>
        </td>
      </tr>
    </Table>,
  );
  expect(screen.getByRole("rowheader")).toHaveTextContent("Sample");
  expect(screen.queryByText("No entries.")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Choose" }));
  expect(action).toHaveBeenCalledOnce();
});
