import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ImageUploadField } from "./index";

function Example({ disabled, error }: { disabled: boolean; error: string }) {
  const [preview, setPreview] = useState<{ src: string; alt: string }>();
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview.src);
    },
    [preview],
  );

  return (
    <div className="max-w-80">
      <ImageUploadField
        label="Imagen"
        selectLabel="Cargar imagen"
        removeLabel="Quitar imagen"
        hint="Elegí una imagen de tu dispositivo."
        disabled={disabled}
        error={error}
        accept="image/*"
        preview={preview}
        onSelect={(file) =>
          setPreview({ src: URL.createObjectURL(file), alt: file.name })
        }
        onRemove={() => setPreview(undefined)}
      />
    </div>
  );
}

export default {
  title: "Controls/Image upload field",
  component: Example,
  args: { disabled: false, error: "" },
  argTypes: { disabled: { control: "boolean" }, error: { control: "text" } },
} satisfies Meta<typeof Example>;

export const Interactive: StoryObj<typeof Example> = {};
export const Error: StoryObj<typeof Example> = {
  args: { error: "No se pudo usar esta imagen." },
};
export const Disabled: StoryObj<typeof Example> = { args: { disabled: true } };
