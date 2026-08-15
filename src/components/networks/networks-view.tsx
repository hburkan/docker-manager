"use client";

import { useState } from "react";
import { Network as NetworkIcon, Lock } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatDateShort } from "@/lib/format";
import type { DockerNetwork } from "@/lib/docker/types";
import { SearchInput } from "@/components/docker/search-input";
import { DataTable, type Column } from "@/components/docker/data-table";
import { EmptyState } from "@/components/docker/empty-state";
import { useDataTable } from "@/hooks/use-data-table";

export function NetworksView({ networks }: { networks: DockerNetwork[] }) {
  const [search, setSearch] = useState("");

  const table = useDataTable<DockerNetwork>({
    rows: networks,
    search,
    getSearchText: (n) => `${n.name} ${n.driver} ${n.scope}`,
    sortValues: {
      name: (n) => n.name,
      driver: (n) => n.driver,
      containers: (n) => n.containers.length,
      created: (n) => n.createdAt ?? "",
    },
    initialSort: { key: "name", dir: "asc" },
  });

  const columns: Column<DockerNetwork>[] = [
    {
      key: "name",
      label: "Name",
      sortable: true,
      className: "min-w-[200px]",
      render: (n) => (
        <span className="flex items-center gap-2.5 text-sm font-medium">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
            <NetworkIcon className="size-4" />
          </span>
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate font-mono text-xs">{n.name}</span>
              {n.internal && (
                <Badge variant="outline" className="h-5 gap-1 px-1.5 font-normal text-muted-foreground">
                  <Lock className="size-3" />
                  internal
                </Badge>
              )}
            </span>
            <span className="block font-mono text-[11px] text-muted-foreground">{n.id.slice(0, 12)}</span>
          </span>
        </span>
      ),
    },
    {
      key: "driver",
      label: "Driver",
      sortable: true,
      render: (n) => <span className="font-mono text-xs text-muted-foreground">{n.driver}</span>,
    },
    {
      key: "scope",
      label: "Scope",
      render: (n) => <span className="text-xs text-muted-foreground">{n.scope}</span>,
    },
    {
      key: "containers",
      label: "Containers",
      sortable: true,
      className: "text-right",
      render: (n) => (
        <span className={cn("font-mono text-xs", n.containers.length === 0 ? "text-muted-foreground" : "text-foreground")}>
          {n.containers.length}
        </span>
      ),
    },
    {
      key: "ipv6",
      label: "IPv6",
      render: (n) => (
        <span className="text-xs text-muted-foreground">{n.ipv6 ? "enabled" : "—"}</span>
      ),
    },
    {
      key: "created",
      label: "Created",
      sortable: true,
      className: "text-right text-muted-foreground",
      render: (n) => <span className="whitespace-nowrap text-xs">{formatDateShort(n.createdAt)}</span>,
    },
  ];

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold">{networks.length} network{networks.length === 1 ? "" : "s"}</CardTitle>
          <SearchInput value={search} onChange={setSearch} placeholder="Search networks…" className="w-52" />
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <DataTable<DockerNetwork>
          columns={columns}
          rows={table.rows}
          sort={table.sort}
          onSort={table.toggleSort}
          rowKey={(n) => n.id}
          mobileCards={(n) => (
            <Card>
              <CardContent className="flex items-center gap-3 p-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
                  <NetworkIcon className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-xs font-medium">{n.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {n.driver} · {n.containers.length} container{n.containers.length === 1 ? "" : "s"}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
          empty={
            <div className="p-4 md:p-6">
              <EmptyState
                icon={NetworkIcon}
                title={search ? "No networks match your search" : "No networks"}
                description="Networks created on this Docker host will appear here."
              />
            </div>
          }
        />
      </CardContent>
    </Card>
  );
}