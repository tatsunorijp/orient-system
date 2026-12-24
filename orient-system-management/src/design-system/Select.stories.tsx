import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { useArgs } from "storybook/preview-api";
import { Button, Modal, Select, type SelectProps } from "./index";

const categories = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "sides", label: "Sides" },
  { value: "desserts", label: "Desserts" },
];
const defaults = {
  label: "Category",
  placeholder: "Choose a category",
  options: categories,
  required: true,
};
function Example({
  value: initial = null,
  ...props
}: Partial<Omit<SelectProps, "onValueChange">>) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <Select {...defaults} {...props} value={value} onValueChange={setValue} />
  );
}
const meta = {
  title: "Controls/Select",
  component: Example,
} satisfies Meta<typeof Example>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Interactive: Story = {
  args: {
    ...defaults,
    value: null,
    disabled: false,
    supportingText: "Choose one category.",
  },
  argTypes: {
    value: {
      control: "select",
      options: [null, ...categories.map((option) => option.value)],
    },
    options: { control: false },
  },
  render: function InteractiveSelect(args) {
    const [, updateArgs] = useArgs();
    return (
      <div className="grid max-w-80 gap-4 justify-items-start">
        <Select
          {...defaults}
          {...args}
          name="category"
          value={args.value ?? null}
          onValueChange={(value) => updateArgs({ value })}
        />
        <Button variant="secondary" onClick={() => updateArgs({ value: null })}>
          Reset selection
        </Button>
      </div>
    );
  },
};

export const States: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="grid max-w-2xl grid-cols-1 gap-6 pb-48 sm:grid-cols-2">
      <Example label="Placeholder" />
      <Example label="Selected" value="breakfast" />
      <Example label="Disabled" value="lunch" disabled />
      <Example label="Error" error="Choose a category." />
      <Example
        label="Empty list"
        options={[]}
        placeholder="No categories available"
        required={false}
      />
      <Example label="Open" value="breakfast" />
    </div>
  ),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole("combobox", { name: "Open" }));
  },
};

const longOptions = [
  {
    value: "special",
    label: "Special selections for weekend brunch and seasonal celebrations",
  },
  ...Array.from({ length: 30 }, (_, i) => ({
    value: String(i),
    label: "Collection " + (i + 1),
  })),
];
function LayoutExamples() {
  const [open, setOpen] = useState(false);
  return (
    <div className="flex min-h-[calc(100dvh-2rem)] max-w-80 flex-col items-start gap-6">
      <div className="w-full max-w-56">
        <Example label="Narrow field" value="special" options={longOptions} />
      </div>
      <Example
        label="Disabled option"
        options={categories.map((option) => ({
          ...option,
          disabled: option.value === "lunch",
        }))}
      />
      <Button onClick={() => setOpen(true)}>Open dialog</Button>
      <Modal
        open={open}
        title="Preferences"
        closeLabel="Close"
        onClose={() => setOpen(false)}
      >
        <div className="mt-4">
          <Example />
        </div>
      </Modal>
      <div className="mt-auto w-full">
        <Example label="Viewport edge" options={longOptions} />
      </div>
    </div>
  );
}

export const Layout: Story = {
  parameters: { controls: { disable: true } },
  render: () => <LayoutExamples />,
};
