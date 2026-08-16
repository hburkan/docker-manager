"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";
import { NAV_ITEMS, type NavItem } from "./nav";

interface SidebarNavProps {
  collapsed?: boolean;
  onNavigate?: () => void;
}

export function SidebarNav({ collapsed = false, onNavigate }: SidebarNavProps) {
  const pathname = usePathname();
  const m = pathname.match(/^\/servers\/([^/]+)(\/.*)?$/);
  const serverId = m?.[1] ?? null;

  function hrefFor(item: NavItem): string {
    if (serverId) {
      if (item.match.test(pathname)) return pathname;
      return `/servers/${serverId}${item.href === "/" ? "" : item.href}`;
    }
    return item.href;
  }

  return (
    <nav className="flex flex-col gap-1 px-2" aria-label="Main navigation">
      {NAV_ITEMS.map((item) => {
        const active = item.match.test(pathname);
        const Icon = item.icon;
        return (
          <Link
            key={item.href}
            href={hrefFor(item)}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            title={collapsed ? item.label : undefined}
            className={cn(
              "flex h-8 items-center gap-2.5 rounded-md px-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active && "bg-sidebar-accent text-sidebar-accent-foreground",
              collapsed && "justify-center px-0"
            )}
          >
            <Icon className="size-4 shrink-0" />
            {!collapsed && <span className="truncate">{item.label}</span>}
          </Link>
        );
      })}
    </nav>
  );
}