"use client";

import Link from "next/link";
import { Boxes, Container as ContainerIcon } from "lucide-react";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatBytes, formatDateShort, formatPercent } from "@/lib/format";
import type { Container } from "@/lib/docker/types";
import { StatusBadge } from "@/components/docker/status-badge";
import { SourceBadge } from "@/components/docker/source-badge";
import { AppIcon } from "@/components/docker/app-icon";
import { VersionBadge } from "@/components/docker/version-badge";
import { PortBadge } from "@/components/docker/port-badge";
import { SearchInput } from "@/components/docker/search-input";
import { FilterSelect } from "@/components/docker/filter-select";
import { DataTable, type Column } from "@/components/docker/data-table";
import { ContainerCard } from "@/components/docker/container-card";
import { EmptyState } from "@/components/docker/empty-state";
import { useDataTable, type SortState } from "@/hooks/use-data-table";

type StatusFilter = "all" | "running" | "stopped";

interface ContainersTableProps {
  containers: Container[];
  title?: string;
  description?: string;
  emptyAction?: React.ReactNode;
  initialSort?: SortState;
}

export function ContainersTable({
  containers,
  title,
  description,
  emptyAction,
  initialSort = { key: "name", dir: "asc" },
}: ContainersTableProps) {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");

  const filtered = containers.filter((c) =>
    status === "all" ? true : status === "running" ? c.running : !c.running
  );

  const table = useDataTable<Container>({
    rows: filtered,
    search,
    getSearchText: (c) => `${c.name} ${c.repository ?? ""} ${c.image} ${c.compose.project ?? ""}`,
    sortValues: {
      name: (c) => c.name,
      state: (c) => (c.running ? 0 : c.health === "unhealthy" ? 2 : 1),
      cpu: (c) => c.cpuUsage ?? -1,
      memory: (c) => c.memoryUsageBytes ?? -1,
      project: (c) => c.compose.project ?? "",
      created: (c) => c.created,
    },
    initialSort,
  });

  const columns: Column<Container>[] = [
    {
      key: "name",
      label: "Name",
      sortable: true,
      className: "min-w-[220px]",
      render: (c) => (
        <Link
          href={`/containers/${c.shortId}`}
          className="group flex items-center gap-2.5 text-sm font-medium hover:text-primary"
        >
          <AppIcon name={c.name} />
          <span className="min-w-0">
            <span className="flex items-center gap-1.5">
              <span className="truncate">{c.name}</span>
              <SourceBadge source={c.source} hasCompose={!!c.compose.project} />
            </span>
            <span className="block font-mono text-xs font-normal text-muted-foreground">
              {c.repository ?? c.image}
            </span>
          </span>
        </Link>
      ),
    },
    {
      key: "state",
      label: "Status",
      sortable: true,
      render: (c) => <StatusBadge state={c.state} health={c.health} />,
    },
    {
      key: "image",
      label: "Image",
      render: (c) => <VersionBadge version={c.imageTag} />,
    },
    {
      key: "cpu",
      label: "CPU",
      sortable: true,
      render: (c) => (
        <span className={cn("font-mono text-xs", (c.cpuUsage ?? 0) > 60 ? "text-warning" : "text-muted-foreground")}>
          {formatPercent(c.cpuUsage)}
        </span>
      ),
    },
    {
      key: "memory",
      label: "Memory",
      sortable: true,
      render: (c) => (
        <span className="font-mono text-xs text-muted-foreground">{formatBytes(c.memoryUsageBytes)}</span>
      ),
    },
    {
      key: "ports",
      label: "Ports",
      render: (c) => <PortBadge ports={c.ports} max={2} />,
    },
    {
      key: "project",
      label: "Project",
      sortable: true,
      render: (c) => (
        <span className="text-xs text-muted-foreground">{c.compose.project ?? "—"}</span>
      ),
    },
    {
      key: "created",
      label: "Created",
      sortable: true,
      className: "text-right text-muted-foreground",
      render: (c) => <span className="whitespace-nowrap text-xs">{formatDateShort(c.created)}</span>,
    },
  ];

  return (
    <Card>
      {(title || description) && (
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {title && <CardTitle className="text-sm font-semibold">{title}</CardTitle>}
            <div className="flex items-center gap-2">
              <SearchInput value={search} onChange={setSearch} placeholder="Search containers…" className="w-52" />
              <FilterSelect
                label="Status filter"
                value={status}
                onChange={(v) => setStatus(v as StatusFilter)}
                options={[
                  { label: "Running", value: "running" },
                  { label: "Stopped", value: "stopped" },
                ]}
              />
            </div>
          </div>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </CardHeader>
      )}
      <CardContent className={title ? "pt-0" : "p-0"}>
        <DataTable<Container>
          columns={columns}
          rows={table.rows}
          sort={table.sort}
          onSort={table.toggleSort}
          rowKey={(c) => c.id}
          mobileCards={(c) => <ContainerCard container={c} />}
          empty={
            <div className="p-4 md:p-6">
              <EmptyState
                icon={status === "all" && search ? ContainerIcon : Boxes}
                title={
                  status === "all" && search
                    ? "No containers match your search"
                    : status === "stopped"
                      ? "No stopped containers"
                      : "No containers found"
                }
                description="Containers running on this Docker host will appear here."
                action={emptyAction}
              />
            </div>
          }
        />
      </CardContent>
    </Card>
  );
}