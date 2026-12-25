import type { Meta, StoryObj } from "@storybook/react-vite";
import { Button, IconButton, Icon, iconNames } from "./index";
const meta = {
  title: "Controls/Actions",
  component: Button,
  args: {
    children: "Save changes",
    variant: "primary",
    size: "medium",
    disabled: false,
  },
  argTypes: {
    variant: {
      control: "select",
      options: ["primary", "secondary", "tertiary", "danger"],
    },
    size: { control: "radio", options: ["small", "medium", "large"] },
    icon: { control: false },
  },
} satisfies Meta<typeof Button>;
export default meta;
export const Playground: StoryObj<typeof meta> = {};
export function Sizes() {
  return (
    <div className="grid gap-6">
      {(["small", "medium", "large"] as const).map((size) => (
        <div key={size} className="flex flex-wrap gap-3 items-center">
          {(["primary", "secondary", "tertiary", "danger"] as const).map(
            (variant) => (
              <Button
                key={variant}
                size={size}
                variant={variant}
                icon={
                  <Icon
                    name={variant === "danger" ? "Trash2" : "Plus"}
                    size={size === "small" ? 16 : 20}
                  />
                }
              >
                {variant === "danger" ? "Remove item" : "Add item"}
              </Button>
            ),
          )}
          <IconButton size={size} aria-label="Edit">
            <Icon name="Pencil" size={size === "small" ? 16 : 20} />
          </IconButton>
          <IconButton size={size} disabled aria-label="Delete">
            <Icon name="Trash2" size={size === "small" ? 16 : 20} />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
export function Icons() {
  return (
    <div className="flex flex-wrap gap-4">
      {iconNames.map((name) => (
        <div
          key={name}
          className="grid justify-items-center gap-2 text-icon text-caption"
        >
          <Icon name={name} />
          {name}
        </div>
      ))}
    </div>
  );
}
