import { useState } from "react";
import {
  TextField,
  Checkbox,
  Switch,
  MultiSelect,
  SidebarItem,
  Tabs,
  Separator,
} from "./index";
export default { title: "Controls/Inputs" };
export function Fields() {
  return (
    <div className="grid gap-4 max-w-80">
      <TextField label="Name" placeholder="Enter a name" />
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
    </div>
  );
}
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
