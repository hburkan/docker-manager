"use client";

import { useState } from "react";
import { Boxes, FileCode2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatBytes, formatDateShort } from "@/lib/format";
import type { Image } from "@/lib/docker/types";
import { SearchInput } from "@/components/docker/search-input";
import { DataTable, type Column } from "@/components/docker/data-table";
import { EmptyState } from "@/components/docker/empty-state";
import { useDataTable } from "@/hooks/use-data-table";

export function ImagesView({ images }: { images: Image[] }) {
  const [search, setSearch] = useState("");

  const table = useDataTable<Image>({
    rows: images,
    search,
    getSearchText: (i) => `${i.repository ?? ""} ${i.tag ?? ""} ${i.repoTags.join(" ")} ${i.digest ?? ""}`,
    sortValues: {
      name: (i) => i.repository ?? "",
      size: (i) => i.sizeBytes,
      created: (i) => i.created,
      containers: (i) => i.containers,
    },
    initialSort: { key: "name", dir: "asc" },
  });

  const columns: Column<Image>[] = [
    {
      key: "name",
      label: "Image",
      sortable: true,
      className: "min-w-[260px]",
      render: (i) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <span className="truncate">{i.repository ?? <span className="text-muted-foreground">(untagged)</span>}</span>
            {i.tag && <Badge variant="outline" className="h-5 px-1.5 font-mono font-normal text-muted-foreground">{i.tag}</Badge>}
          </div>
          {i.digest && <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">{i.digest}</p>}
        </div>
      ),
    },
    {
      key: "id",
      label: "ID",
      render: (i) => <span className="font-mono text-xs text-muted-foreground">{i.shortId}</span>,
    },
    {
      key: "size",
      label: "Size",
      sortable: true,
      className: "text-right",
      render: (i) => <span className="font-mono text-xs text-muted-foreground">{formatBytes(i.sizeBytes)}</span>,
    },
    {
      key: "containers",
      label: "Containers",
      sortable: true,
      className: "text-right",
      render: (i) => <span className="font-mono text-xs text-muted-foreground">{i.containers}</span>,
    },
    {
      key: "created",
      label: "Created",
      sortable: true,
      className: "text-right text-muted-foreground",
      render: (i) => <span className="whitespace-nowrap text-xs">{formatDateShort(i.created)}</span>,
    },
  ];

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="text-sm font-semibold">{images.length} image{images.length === 1 ? "" : "s"}</CardTitle>
          <SearchInput value={search} onChange={setSearch} placeholder="Search images…" className="w-52" />
        </div>
      </CardHeader>
      <CardContent className="pt-0">
        <DataTable<Image>
          columns={columns}
          rows={table.rows}
          sort={table.sort}
          onSort={table.toggleSort}
          rowKey={(i) => i.id}
          mobileCards={(i) => (
            <Card>
              <CardContent className="flex items-center gap-3 p-3">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-muted/70 text-muted-foreground">
                  <Boxes className="size-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {i.repository ?? <span className="text-muted-foreground">(untagged)</span>}
                    {i.tag && <span className="ml-1 font-mono text-xs text-muted-foreground">:{i.tag}</span>}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                    {formatBytes(i.sizeBytes)} · {formatDateShort(i.created)}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
          empty={
            <div className="p-4 md:p-6">
              <EmptyState
                icon={FileCode2}
                title={search ? "No images match your search" : "No images"}
                description="Images pulled on this Docker host will appear here."
              />
            </div>
          }
        />
      </CardContent>
    </Card>
  );
}