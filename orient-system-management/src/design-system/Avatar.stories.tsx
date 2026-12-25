import { Avatar } from "./index";

export default { title: "Avatar", component: Avatar };

export function Sizes() {
  return (
    <div className="flex flex-wrap items-center gap-6">
      {(["small", "medium", "large"] as const).map((size) => (
        <Avatar key={size} name="Alex Rivera" size={size} />
      ))}
    </div>
  );
}
