import {
  CircleCheck, CircleX, Clock, FileText, FolderOpen, Info, ListOrdered, LoaderCircle, MonitorSmartphone, Send, Settings,
  SlidersHorizontal, TriangleAlert, Users, LayoutDashboard, Building2, Moon, Sun, Menu, X, Plus, ChevronRight, Download, Copy, Ruler, Layers, Pentagon, PenLine, Eraser, Search, Undo2, Check,
  Leaf, Bell, User, SprayCan, Camera, Scan, Mountain, Cpu, HardDrive, Box, ArrowRight, Minus, Map as MapIcon, MapPin, Wind, Droplet, Gauge, Thermometer, Waves, Sun as SunIcon, CloudSun, Cloud, CloudRain, CloudDrizzle, CloudLightning, CloudFog,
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
  clients: Users, deliveries: Send, settings: Settings, reseller: Building2, spray: SprayCan,
};
export { Moon, Sun, Menu, X, Plus, ChevronRight, Download, Copy, Ruler, Layers, TriangleAlert, CircleCheck, CircleX, FolderOpen, Pentagon, PenLine, Eraser, Search, Undo2, Check };
export { Leaf, Bell, User, SprayCan, Camera, Scan, Mountain, Cpu, HardDrive, Box, ArrowRight, Minus, MapIcon, MapPin, Wind, Droplet, Gauge, Thermometer, Waves, SunIcon, CloudSun, Cloud, CloudRain, CloudDrizzle, CloudLightning, CloudFog, Info, Clock, LoaderCircle, Settings };
