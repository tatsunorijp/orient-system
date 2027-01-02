import { useEffect, useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ImageUploadField } from "./index";

function Example({
  disabled,
  error,
  unavailable,
}: {
  disabled: boolean;
  error: string;
  unavailable?: boolean;
}) {
  const [preview, setPreview] = useState<{ src: string; alt: string }>();
  const [hasImage, setHasImage] = useState(unavailable);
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
        hasImage={hasImage}
        error={hasImage ? "No se pudo cargar la imagen." : error}
        accept="image/*"
        preview={preview}
        onSelect={(file) => {
          setHasImage(false);
          setPreview({ src: URL.createObjectURL(file), alt: file.name });
        }}
        onRemove={() => {
          setHasImage(false);
          setPreview(undefined);
        }}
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
export const UnavailablePreview: StoryObj<typeof Example> = {
  args: { unavailable: true },
};
export const Error: StoryObj<typeof Example> = {
  args: { error: "No se pudo usar esta imagen." },
};
export const Disabled: StoryObj<typeof Example> = { args: { disabled: true } };
