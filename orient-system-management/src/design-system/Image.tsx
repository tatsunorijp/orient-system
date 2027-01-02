import { useState } from "react";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";

export type ImageProps =
  | { state: "ready"; src: string; alt: string; errorLabel?: string }
  | { state: "loading" | "error" | "noImage"; label?: string };

export function Image(props: ImageProps) {
  return (
    <Tile key={props.state === "ready" ? props.src : props.state} {...props} />
  );
}

function Tile(props: ImageProps) {
  const [failed, setFailed] = useState(false);
  const state = failed ? "error" : props.state;
  const label =
    props.state === "ready"
      ? failed && (props.errorLabel ?? props.alt)
      : props.label;
  return (
    <span
      data-ui="image"
      data-state={state}
      className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-(--radius-8) bg-surface-muted text-icon-muted"
      role={label ? "img" : undefined}
      aria-label={label || undefined}
    >
      {props.state === "ready" && !failed ? (
        <img
          src={props.src}
          alt={props.alt}
          decoding="async"
          draggable={false}
          className="size-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : state === "loading" ? (
        <Spinner size={20} />
      ) : (
        <Icon name={state === "error" ? "ImageOff" : "Image"} size={20} />
      )}
    </span>
  );
}
