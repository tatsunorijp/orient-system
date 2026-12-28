import { useState } from "react";
import type { StoryObj } from "@storybook/react-vite";
import {
  TextField,
  TextArea,
  Checkbox,
  Switch,
  MultiSelect,
  SidebarItem,
  Tabs,
  Separator,
} from "./index";
export default { title: "Controls/Inputs" };

function passwordProps(label: string) {
  return {
    type: "password" as const,
    label,
    showPasswordLabel: "Show " + label.toLowerCase(),
    hidePasswordLabel: "Hide " + label.toLowerCase(),
  };
}

export const Fields: StoryObj = {
  render: () => (
    <div className="grid max-w-2xl grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-6">
      <div className="grid max-w-80 content-start gap-4">
        <TextField label="Name" placeholder="Enter a name" />
        <TextField label="Email" type="email" placeholder="name@example.com" />
        <TextField
          label="Search"
          icon="Search"
          type="search"
          placeholder="Find items"
        />
        <TextField
          label="Description"
          hint="Use a short description."
          defaultValue="Evening selection"
        />
        <TextField
          label="Reference"
          defaultValue="A15"
          error="This reference is already in use."
        />
        <TextField label="Status" disabled placeholder="Unavailable" />
        <TextField label="Code" readOnly value="A16" />
        <TextField label="Cantidad" inputMode="numeric" />
        <TextField
          label="Medida"
          inputMode="decimal"
          hint="Escribí un valor."
        />
        <TextArea
          label="Notas"
          placeholder="Opcional"
          hint="Podés usar varias líneas."
        />
        <TextArea
          label="Resumen"
          defaultValue="Primera línea"
          error="Revisá el texto."
        />
        <TextArea label="Lectura" value="Texto de ejemplo" readOnly />
        <TextArea label="Inactivo" placeholder="No disponible" disabled />
      </div>
      <div className="grid max-w-80 content-start gap-4">
        <TextField
          {...passwordProps("Password")}
          placeholder="Enter a password"
        />
        <TextField
          {...passwordProps("Filled password")}
          defaultValue="Sample-01"
        />
        <TextField
          {...passwordProps("Visible example")}
          defaultValue="Sample-02"
        />
        <TextField
          {...passwordProps("Focused password")}
          defaultValue="Sample-03"
          hint="Use the button to check the value."
        />
        <TextField
          {...passwordProps("Store password")}
          icon="Store"
          defaultValue="Sample-04"
          error="Choose a different password."
        />
        <TextField
          {...passwordProps("Disabled password")}
          disabled
          defaultValue="Sample-05"
        />
        <TextField
          {...passwordProps("Read-only password")}
          readOnly
          value="Sample-06"
        />
      </div>
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(
      canvas.getByRole("button", { name: "Show visible example" }),
    );
    canvas.getByLabelText("Focused password").focus({ preventScroll: true });
  },
};

export function Selection() {
  return (
    <div className="grid justify-items-start gap-3 max-w-80">
      <Checkbox label="All items" mixed />
      <Checkbox label="First item" defaultChecked />
      <Checkbox label="Second item" />
      <Checkbox label="Unavailable" disabled defaultChecked />
      <Separator />
      <Switch label="Available" defaultChecked />
      <Switch size="small" label="Visible" />
      <Switch disabled label="Locked" defaultChecked />
    </div>
  );
}
const options = [
  { label: "Breakfast", value: "am" },
  { label: "Lunch", value: "pm" },
  { label: "Dinner", value: "eve" },
  { label: "Seasonal", value: "season", disabled: true },
];
export function Multiple() {
  const [value, setValue] = useState(["am"]);
  const [required, setRequired] = useState<string[]>([]);
  const props = {
    options,
    value,
    onChange: setValue,
    placeholder: "Choose times",
    removeLabel: (name: string) => "Remove " + name,
  };
  return (
    <div className="grid max-w-80 gap-4">
      <MultiSelect {...props} label="Times" />
      <MultiSelect
        {...props}
        label="Required times"
        error={required.length ? undefined : "Select at least one time."}
        value={required}
        onChange={setRequired}
      />
      <MultiSelect {...props} label="Locked times" disabled />
    </div>
  );
}
export function Navigation() {
  const [value, setValue] = useState("details");
  return (
    <div className="grid gap-6">
      <div className="flex gap-3">
        {[false, true].map((collapsed) => (
          <div
            className="grid bg-surface p-2 rounded-(--radius-16) border border-border gap-1"
            key={String(collapsed)}
          >
            <SidebarItem
              current
              href="#details"
              icon="Package"
              label="Items"
              collapsed={collapsed}
            />
            <SidebarItem
              href="#hours"
              icon="Clock"
              label="Hours"
              collapsed={collapsed}
            />
            <SidebarItem
              href="#preferences"
              icon="Settings"
              label="Preferences"
              disabled
              collapsed={collapsed}
            />
          </div>
        ))}
        <Separator orientation="vertical" contrast="strong" />
      </div>
      <Tabs
        label="Item information"
        value={value}
        onChange={setValue}
        tabs={[
          { id: "details", label: "Details", panel: "Item details" },
          { id: "prices", label: "Pricing", panel: "Pricing information" },
          {
            id: "availability",
            label: "Availability",
            panel: "Availability information",
          },
          {
            id: "history",
            label: "History",
            panel: "Change history",
            disabled: true,
          },
        ]}
      />
    </div>
  );
}
