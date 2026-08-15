import {
  Container,
  HardDrive,
  LayoutDashboard,
  Layers,
  Network,
  Boxes,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  match: RegExp;
}

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", href: "/", icon: LayoutDashboard, match: /^\/$/ },
  { label: "Containers", href: "/containers", icon: Container, match: /^\/containers/ },
  { label: "Images", href: "/images", icon: Boxes, match: /^\/images/ },
  { label: "Volumes", href: "/volumes", icon: HardDrive, match: /^\/volumes/ },
  { label: "Networks", href: "/networks", icon: Network, match: /^\/networks/ },
  { label: "Compose Projects", href: "/compose", icon: Layers, match: /^\/compose/ },
];