"use client";

import { useState } from "react";
import { HardDrive, FolderOpen } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatDateShort } from "@/lib/format";
import type { Volume } from "@/lib/docker/types";
import { SearchInput } from "@/components/docker/search-input";
import { DataTable, type Column } from "@/components/docker/data-table";
import { EmptyState } from "@/components/docker/empty-state";
import { useDataTable } from "@/hooks/use-data-table";

export function VolumesView({ volumes }: { volumes: Volume[] }) {
  const [search, setSearch] = useState("");

  const table = useDataTable<Volume>({
    rows: volumes,
    search,
    getSearchText: (v) => `${v.name} ${v.driver} ${v.mountpoint} ${v.containers.join(" ")}`,
    sortValues: {
      name: (v) => v.name,
      driver: (v) => v.driver,
      containers: (v) => v.containers.length,
      created: (v) => v.createdAt ?? "",
    },
    initialSort: { key: "name", dir: "asc" },
  });

  const columns: Column<Volume>[] = [
    {
      key: "name",
      label: "Name",
      sortable: true,
      className: "min-w-[220px]",
      render: (v) => (
        <span className="flex items-center gap-2.5 text-sm font-medium">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
            <HardDrive className="size-4" />
          </span>
          <span className="min-w-0 truncate font-mono text-xs">{v.name}</span>
        </span>
      ),
    },
    {
      key: "driver",
      label: "Driver",
      sortable: true,
      render: (v) => <span className="font-mono text-xs text-muted-foreground">{v.driver}</span>,
    },
    {
      key: "scope",
      label: "Scope",
      render: (v) => <span className="text-xs text-muted-foreground">{v.scope}</span>,
    },
    {
      key: "mountpoint",
      label: "Mountpoint",
      render: (v) => (
        <span className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
          <FolderOpen className="size-3.5 shrink-0" />
          <span className="truncate">{v.mountpoint}</span>
        </span>
      ),
    },
    {
      key: "containers",
      label: "Used by",
      sortable: true,
      render: (v) =>
        v.containers.length === 0 ? (
          <span className="text-xs text-muted-foreground">—</span>
        ) : (
          <span className="flex flex-wrap gap-1">
            {v.containers.slice(0, 2).map((c) => (
              <Badge key={c} variant="outline" className="h-5 px-1.5 font-mono text-[11px] font-normal text-muted-foreground">
                {c}
              </Badge>
            ))}
            {v.containers.length > 2 && (
              <Badge variant="outline" className="h-5 px-1.5 font-mono text-[11px] font-normal text-muted-foreground">
                +{v.containers.length - 2}
              </Badge>
            )}
          </span>
        ),
    },
    {
      key: "created",
      label: "Created",
      sortable: true,
      className: "text-right text-muted-foreground",
      render: (v) => <span className="whitespace-nowrap text-xs">{formatDateShort(v.createdAt)}</span>,
    },
  ];

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold">{volumes.length} volume{volumes.length === 1 ? "" : "s"}</CardTitle>
          <SearchInput value={search} onChange={setSearch} placeholder="Search volumes…" className="w-52" />
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <DataTable<Volume>
          columns={columns}
          rows={table.rows}
          sort={table.sort}
          onSort={table.toggleSort}
          rowKey={(v) => v.name}
          mobileCards={(v) => (
            <Card>
              <CardContent className="flex items-center gap-3 p-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
                  <HardDrive className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-xs font-medium">{v.name}</p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {v.driver} · {v.containers.length} container{v.containers.length === 1 ? "" : "s"}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
          empty={
            <div className="p-4 md:p-6">
              <EmptyState
                icon={FolderOpen}
                title={search ? "No volumes match your search" : "No volumes"}
                description="Volumes created on this Docker host will appear here."
              />
            </div>
          }
        />
      </CardContent>
    </Card>
  );
}