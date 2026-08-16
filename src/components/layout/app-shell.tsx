"use client";

import { useState } from "react";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { Sidebar } from "./sidebar";
import { Topbar } from "./topbar";
import { SidebarBrand, ServerFooter } from "./sidebar-content";
import { SidebarNav } from "./sidebar-nav";
import type { ServerSummary } from "@/components/servers/server-selector";

export function AppShell({ children, servers }: { children: React.ReactNode; servers: ServerSummary[] }) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="flex min-h-dvh flex-col">
      <Sidebar collapsed={collapsed} servers={servers} />

      <div
        className={cn(
          "flex min-h-dvh flex-1 flex-col transition-[padding-left] duration-200",
          collapsed ? "md:pl-[68px]" : "md:pl-60"
        )}
      >
        <Topbar
          onOpenMobileMenu={() => setMobileOpen(true)}
          onToggleSidebar={() => setCollapsed((c) => !c)}
          servers={servers}
        />
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-64 bg-sidebar p-0 text-sidebar-foreground">
          <SheetHeader className="sr-only">
            <SheetTitle>Navigation</SheetTitle>
            <SheetDescription>Docker Manager navigation</SheetDescription>
          </SheetHeader>
          <div className="flex h-full flex-col">
            <SidebarBrand />
            <div className="flex-1 overflow-y-auto py-3">
              <SidebarNav onNavigate={() => setMobileOpen(false)} />
            </div>
            <div className="border-t border-sidebar-border p-3">
              <ServerFooter servers={servers} />
            </div>
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}