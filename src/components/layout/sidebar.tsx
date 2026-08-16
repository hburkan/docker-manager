"use client";

import { cn } from "@/lib/utils";
import { SidebarBrand, ServerFooter } from "./sidebar-content";
import { SidebarNav } from "./sidebar-nav";
import type { ServerSummary } from "@/components/servers/server-selector";

interface SidebarProps {
  collapsed: boolean;
  servers: ServerSummary[];
}

export function Sidebar({ collapsed, servers }: SidebarProps) {
  return (
    <aside
      data-collapsed={collapsed}
      className={cn(
        "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground transition-[width] duration-200 md:flex",
        collapsed ? "w-[68px]" : "w-60"
      )}
    >
      <SidebarBrand collapsed={collapsed} />
      <div className="flex-1 overflow-y-auto py-3">
        <SidebarNav collapsed={collapsed} />
      </div>
      <div className="border-t border-sidebar-border p-3">
        <ServerFooter collapsed={collapsed} servers={servers} />
      </div>
    </aside>
  );
}