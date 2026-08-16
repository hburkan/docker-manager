"use client";

import { usePathname } from "next/navigation";
import { Menu, PanelLeft, RefreshCw, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { useRefresh } from "@/components/refresh-provider";
import { useSystemInfo } from "@/hooks/use-system-info";
import { Badge } from "@/components/ui/badge";
import { UserMenu } from "@/components/layout/user-menu";
import { ServerSelector, type ServerSummary } from "@/components/servers/server-selector";
import { cn } from "@/lib/utils";

interface TopbarProps {
  onOpenMobileMenu: () => void;
  onToggleSidebar: () => void;
  servers: ServerSummary[];
}

export function Topbar({ onOpenMobileMenu, onToggleSidebar, servers }: TopbarProps) {
  const { refresh } = useRefresh();
  const pathname = usePathname();
  const m = pathname.match(/^\/servers\/([^/]+)(\/.*)?$/);
  const serverId = m?.[1] ?? null;
  const { info, error, loading } = useSystemInfo(serverId);
  const connected = !error && !!info;

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b bg-background/90 px-4 backdrop-blur">
      <div className="flex items-center gap-1.5">
        <Button
          variant="ghost"
          size="icon-sm"
          className="md:hidden"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation"
        >
          <Menu className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          className="hidden text-muted-foreground md:inline-flex"
          onClick={onToggleSidebar}
          aria-label="Toggle sidebar"
        >
          <PanelLeft className="size-4" />
        </Button>
        <ServerSelector servers={servers} serverId={serverId} />
      </div>

      <div className="flex items-center gap-2">
        <div className="hidden items-center gap-2 sm:flex">
          <span
            className={cn(
              "size-2 rounded-full",
              loading && !info ? "bg-muted-foreground/50" : connected ? "bg-success" : "bg-error"
            )}
            aria-hidden
          />
          <span className="text-sm font-medium">{info?.hostname ?? "Connecting…"}</span>
          {info && (
            <Badge variant="outline" className="gap-1 font-normal text-muted-foreground">
              <Database className="size-3" />
              Docker {info.serverVersion}
            </Badge>
          )}
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-muted-foreground"
          onClick={refresh}
          aria-label="Refresh data"
        >
          <RefreshCw className="size-4" />
        </Button>
        <ThemeToggle />
        <UserMenu />
      </div>
    </header>
  );
}