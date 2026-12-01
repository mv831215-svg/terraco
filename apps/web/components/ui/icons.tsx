import {
  CircleCheck, CircleX, Clock, FileText, FolderOpen, Info, ListOrdered, LoaderCircle, MonitorSmartphone, Send, Settings,
  SlidersHorizontal, TriangleAlert, Users, LayoutDashboard, Building2, Moon, Sun, Menu, X, Plus, ChevronRight, Download, Copy, Ruler, Layers, Pentagon, PenLine, Eraser, Search, Undo2, Check,
} from "lucide-react";
import type { IconName } from "@/lib/stages";

// Ícones Lucide: 16 px no texto e 20 px no menu (design system).
const MAP = { "circle-check": CircleCheck, "triangle-alert": TriangleAlert, "circle-x": CircleX, "loader-circle": LoaderCircle, info: Info, send: Send, clock: Clock, file: FileText } as const;

export function StateIcon({ name, size = 14, className }: { name: IconName; size?: number; className?: string }) {
  const Cmp = MAP[name];
  return <Cmp size={size} aria-hidden className={name === "loader-circle" ? `animate-spin ${className ?? ""}` : className} />;
}

export const NavIcons = {
  overview: LayoutDashboard, projects: FolderOpen, queue: ListOrdered, machines: MonitorSmartphone, profiles: SlidersHorizontal,
  clients: Users, deliveries: Send, settings: Settings, reseller: Building2,
};
export { Moon, Sun, Menu, X, Plus, ChevronRight, Download, Copy, Ruler, Layers, TriangleAlert, CircleCheck, CircleX, FolderOpen, Pentagon, PenLine, Eraser, Search, Undo2, Check };
