import {
  Plus,
  Check,
  X,
  Trash2,
  Pencil,
  Copy,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  Ellipsis,
  LayoutGrid,
  List,
  PanelLeft,
  Menu,
  Package,
  GripVertical,
  Shapes,
  Store,
  Settings,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  CircleAlert,
  Info,
  Image,
  ImageOff,
  Upload,
  Eye,
  EyeOff,
  Calendar,
  Clock,
  Sun,
  Moon,
} from "lucide-react";

const glyphs = {
  Plus,
  Check,
  X,
  Trash2,
  Pencil,
  Copy,
  Search,
  SlidersHorizontal,
  ArrowUpDown,
  Ellipsis,
  LayoutGrid,
  List,
  PanelLeft,
  Menu,
  Package,
  GripVertical,
  Shapes,
  Store,
  Settings,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  CheckCircle2: CircleCheck,
  CircleAlert,
  Info,
  Image,
  ImageOff,
  Upload,
  Eye,
  EyeOff,
  Calendar,
  Clock,
  Sun,
  Moon,
};
export type IconName = keyof typeof glyphs;
export const iconNames = Object.keys(glyphs) as IconName[];
export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  const Glyph = glyphs[name];
  if (name === "GripVertical") {
    // The master uses solid 3 px dots on the Lucide grid.
    return (
      <Glyph
        aria-hidden="true"
        size={size}
        fill="currentColor"
        strokeWidth={1}
      />
    );
  }
  return <Glyph aria-hidden="true" size={size} strokeWidth={1.8} />;
}
