"use client";

import { usePathname } from "next/navigation";
import { Container, Server, Cpu } from "lucide-react";
import { cn } from "@/lib/utils";
import { useSystemInfo } from "@/hooks/use-system-info";
import type { ServerSummary } from "@/components/servers/server-selector";

export function SidebarBrand({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <div className={cn("flex h-14 shrink-0 items-center gap-2.5 px-4", collapsed && "justify-center px-0")}>
      <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Container className="size-4" />
      </div>
      {!collapsed && (
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold leading-tight tracking-tight">Docker Manager</p>
          <p className="truncate text-[11px] leading-tight text-muted-foreground">Self-hosted control center</p>
        </div>
      )}
    </div>
  );
}

export function StatusDot({ state }: { state: "loading" | "online" | "offline" }) {
  return (
    <span
      aria-hidden
      className={cn(
        "relative inline-flex size-2 shrink-0",
        state === "online" && "[&>span]:bg-success",
        state === "offline" && "[&>span]:bg-error",
        state === "loading" && "[&>span]:bg-muted-foreground/50"
      )}
    >
      <span className="absolute inset-0 rounded-full bg-current opacity-25" />
      <span className="relative rounded-full bg-current" />
    </span>
  );
}

export function ServerFooter({ collapsed = false, servers }: { collapsed?: boolean; servers?: ServerSummary[] }) {
  const pathname = usePathname();
  const m = pathname.match(/^\/servers\/([^/]+)(\/.*)?$/);
  const serverId = m?.[1] ?? null;
  const { info, error, loading } = useSystemInfo(serverId);
  const connected = !error && !!info;
  const dotState = loading && !info ? "loading" : connected ? "online" : "offline";
  const currentName = servers?.find((s) => s.id === serverId)?.name;

  return (
    <div
      className={cn(
        "rounded-lg border border-sidebar-border bg-sidebar-accent/60 p-2.5",
        collapsed && "p-2"
      )}
    >
      {!collapsed && (
        <>
          <div className="flex items-center gap-2 text-xs">
            <StatusDot state={dotState} />
            <span className="font-medium">{currentName ?? (connected ? "Server online" : "Server offline")}</span>
          </div>
          <div className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Server className="size-3 shrink-0" />
            <span className="truncate">{info?.hostname ?? "—"}</span>
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Cpu className="size-3 shrink-0" />
            <span className="truncate">{info ? `Docker ${info.serverVersion}` : "Docker —"}</span>
          </div>
        </>
      )}
      {collapsed && (
        <div className="flex justify-center">
          <StatusDot state={dotState} />
        </div>
      )}
    </div>
  );
}