"use client";

import { usePathname, useRouter } from "next/navigation";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { ServerStatus } from "@/lib/servers/types";

export interface ServerSummary {
  id: string;
  name: string;
  status: ServerStatus;
}

const DOT: Record<ServerStatus, string> = {
  UNKNOWN: "bg-muted-foreground",
  ONLINE: "bg-success",
  OFFLINE: "bg-muted-foreground",
  ERROR: "bg-error",
  DISABLED: "bg-warning",
};

export function ServerSelector({ servers, serverId }: { servers: ServerSummary[]; serverId?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();

  function targetFor(newId: string): string {
    const m = pathname.match(/^\/servers\/[^/]+(\/.*)?$/);
    if (m) return `/servers/${newId}${m[1] ?? ""}`;
    if (pathname === "/") return `/servers/${newId}`;
    return `/servers/${newId}${pathname}`;
  }

  if (servers.length === 0) {
    return (
      <Select value={null}>
        <SelectTrigger className="text-muted-foreground" disabled>
          <SelectValue>No servers</SelectValue>
        </SelectTrigger>
      </Select>
    );
  }

  const current = servers.find((s) => s.id === serverId);

  return (
    <Select
      value={serverId ?? servers[0].id}
      onValueChange={(v) => {
        if (v) router.push(targetFor(v));
      }}
    >
      <SelectTrigger className="min-w-36" aria-label="Select server">
        <SelectValue>
          {current && <ServerDot status={current.status} />}
          {current?.name ?? "Select server"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent>
        {servers.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            <ServerDot status={s.status} />
            {s.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function ServerDot({ status }: { status: ServerStatus }) {
  return <span className={cn("size-2 shrink-0 rounded-full", DOT[status])} aria-hidden />;
}