"use client";

import Link from "next/link";
import { ArrowLeft, Box, ClipboardList, Layers } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { formatDate, formatUptime } from "@/lib/format";
import type { Container } from "@/lib/docker/types";
import { useNow } from "@/hooks/use-now";
import { StatusBadge } from "@/components/docker/status-badge";
import { SourceBadge } from "@/components/docker/source-badge";
import { AppIcon } from "@/components/docker/app-icon";
import { VersionBadge } from "@/components/docker/version-badge";
import { KeyValueTable } from "@/components/docker/key-value-table";
import { CopyButton } from "@/components/docker/copy-button";
import { StatsView } from "@/components/docker/stats-view";
import { LogViewer } from "@/components/docker/log-viewer";

const ACTION_LABELS = ["Start", "Stop", "Restart", "Remove"];

export function ContainerDetail({ container, serverId }: { container: Container; serverId?: string }) {
  const now = useNow();
  const uptimeSeconds =
    container.startedAt && now
      ? Math.max(0, now - new Date(container.startedAt).getTime()) / 1000
      : null;

  const overviewRows = [
    { key: "State", value: <StatusBadge state={container.state} health={container.health} /> },
    { key: "Image", value: <VersionBadge version={container.imageTag} className="max-w-[280px]" /> },
    { key: "Image ID", value: <span className="font-mono">{container.imageId}</span>, mono: true, copyable: true },
    { key: "Created", value: formatDate(container.created) },
    { key: "Started", value: formatDate(container.startedAt) },
    { key: "Uptime", value: uptimeSeconds != null ? formatUptime(uptimeSeconds) : "—" },
    { key: "Exit code", value: container.exitCode != null ? String(container.exitCode) : "—" },
    { key: "Restart count", value: String(container.restarts) },
    { key: "Command", value: <span className="font-mono">{container.command ?? "—"}</span>, mono: true },
  ];

  const composeRows = container.compose.project
    ? [
        { key: "Project", value: container.compose.project },
        { key: "Service", value: container.compose.service ?? "—" },
        { key: "Version", value: container.compose.version ?? "—" },
        { key: "Working dir", value: container.compose.workingDir ?? "—", mono: true },
        ...container.compose.configFiles.map((f) => ({ key: "Config file", value: f, mono: true })),
      ]
    : null;

  const envRows = Object.entries(container.env)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, value: v, mono: true, copyable: true, truncate: true }));

  const labelRows = Object.entries(container.labels)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => ({ key: k, value: v, mono: true, truncate: true }));

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 gap-1"
          render={<Link href="/containers" />}
        >
          <ArrowLeft className="size-3.5" />
          Containers
        </Button>
      </div>

      <div className="flex flex-col gap-4">
        <div className="flex items-start gap-3">
          <AppIcon name={container.name} className="size-11 rounded-xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight">{container.name}</h1>
              <SourceBadge source={container.source} hasCompose={!!container.compose.project} />
            </div>
            <p className="mt-0.5 flex items-center gap-1.5 font-mono text-sm text-muted-foreground">
              <span className="truncate">{container.image}</span>
              <CopyButton text={container.id} />
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <StatusBadge state={container.state} health={container.health} />
              {container.compose.project && (
                <Link href={`/compose#${container.compose.project}`}>
                  <Badge variant="outline" className="gap-1 font-normal text-muted-foreground hover:text-foreground">
                    <Layers className="size-3" />
                    {container.compose.project}
                  </Badge>
                </Link>
              )}
            </div>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <div className="flex gap-1.5">
              {ACTION_LABELS.map((label) => (
                <Button key={label} variant="outline" size="sm" disabled>
                  {label}
                </Button>
              ))}
            </div>
            <span className="text-[11px] text-muted-foreground">Read-only mode</span>
          </div>
        </div>
      </div>

      <Tabs defaultValue="overview" className="space-y-4">
        <TabsList className="w-full justify-start overflow-x-auto [&>*]:shrink-0">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="stats">Stats</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
          <TabsTrigger value="environment">Environment</TabsTrigger>
          <TabsTrigger value="mounts">Mounts</TabsTrigger>
          <TabsTrigger value="ports">Ports</TabsTrigger>
          <TabsTrigger value="networks">Networks</TabsTrigger>
          <TabsTrigger value="labels">Labels</TabsTrigger>
          {composeRows && <TabsTrigger value="compose">Compose</TabsTrigger>}
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <KeyValueTable rows={overviewRows} />
          {composeRows && (
            <>
              <div className="flex items-center gap-2 pt-1">
                <ClipboardList className="size-4 text-muted-foreground" />
                <h2 className="text-sm font-semibold">Compose metadata</h2>
              </div>
              <KeyValueTable rows={composeRows} />
            </>
          )}
        </TabsContent>

        <TabsContent value="stats">
          <StatsView containerId={container.id} serverId={serverId} />
        </TabsContent>

        <TabsContent value="logs">
          <LogViewer containerId={container.id} serverId={serverId} />
        </TabsContent>

        <TabsContent value="environment">
          <KeyValueTable
            rows={envRows}
            empty={<p className="p-6 text-center text-sm text-muted-foreground">No environment variables.</p>}
          />
        </TabsContent>

        <TabsContent value="mounts">
          <MountsTable container={container} />
        </TabsContent>

        <TabsContent value="ports">
          <PortsTable container={container} />
        </TabsContent>

        <TabsContent value="networks">
          <NetworksTable container={container} />
        </TabsContent>

        <TabsContent value="labels">
          <KeyValueTable
            rows={labelRows}
            empty={<p className="p-6 text-center text-sm text-muted-foreground">No labels.</p>}
          />
        </TabsContent>

        {composeRows && (
          <TabsContent value="compose">
            <Card>
              <CardContent className="p-4 text-sm">
                <div className="flex items-start gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
                    <Layers className="size-4" />
                  </div>
                  <div className="space-y-1">
                    <p className="font-medium">{container.compose.project}</p>
                    <p className="text-muted-foreground">
                      {container.compose.workingDir ?? "Managed by Docker Compose"}
                    </p>
                    {container.compose.configFiles.map((f) => (
                      <p key={f} className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                        <Box className="size-3 shrink-0" />
                        {f}
                      </p>
                    ))}
                    <Separator className="my-2" />
                    <p className="text-xs text-muted-foreground">
                      This container is part of a Compose project. Use the project page to view the full service
                      set.
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}

function MountsTable({ container }: { container: Container }) {
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="h-9 px-4 font-medium">Type</th>
              <th className="h-9 px-4 font-medium">Source</th>
              <th className="h-9 px-4 font-medium">Destination</th>
              <th className="h-9 px-4 font-medium">Mode</th>
              <th className="h-9 px-4 font-medium">RW</th>
            </tr>
          </thead>
          <tbody>
            {container.mounts.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-muted-foreground">
                  No mounts.
                </td>
              </tr>
            )}
            {container.mounts.map((m, i) => (
              <tr key={i} className="border-b last:border-0">
                <td className="px-4 py-2 font-mono text-xs">{m.type}</td>
                <td className="max-w-[240px] truncate px-4 py-2 font-mono text-xs text-muted-foreground">
                  {m.source ?? "—"}
                </td>
                <td className="max-w-[240px] truncate px-4 py-2 font-mono text-xs">{m.destination}</td>
                <td className="px-4 py-2 font-mono text-xs text-muted-foreground">{m.mode ?? "—"}</td>
                <td className="px-4 py-2 text-xs">{m.rw ? "yes" : "no"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function PortsTable({ container }: { container: Container }) {
  return (
    <Card>
      <CardContent className="overflow-x-auto p-0">
        <table className="w-full min-w-[440px] text-left text-sm">
          <thead>
            <tr className="border-b text-xs text-muted-foreground">
              <th className="h-9 px-4 font-medium">IP</th>
              <th className="h-9 px-4 font-medium">Published</th>
              <th className="h-9 px-4 font-medium">Container</th>
              <th className="h-9 px-4 font-medium">Protocol</th>
            </tr>
          </thead>
          <tbody>
            {container.ports.length === 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-6 text-center text-muted-foreground">
                  No published ports.
                </td>
              </tr>
            )}
            {container.ports.map((p, i) => (
              <tr key={i} className="border-b last:border-0">
                <td className="px-4 py-2 font-mono text-xs text-muted-foreground">{p.ip || "0.0.0.0"}</td>
                <td className="px-4 py-2 font-mono text-xs">{p.publicPort ?? "—"}</td>
                <td className="px-4 py-2 font-mono text-xs">{p.privatePort}</td>
                <td className="px-4 py-2 font-mono text-xs text-muted-foreground">{p.type}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </CardContent>
    </Card>
  );
}

function NetworksTable({ container }: { container: Container }) {
  return (
    <div className="flex flex-wrap gap-2">
      {container.networks.length === 0 && (
        <p className="w-full p-6 text-center text-sm text-muted-foreground">Not attached to any network.</p>
      )}
      {container.networks.map((n) => (
        <Badge key={n} variant="outline" className="gap-1.5 px-2.5 py-1 font-mono font-normal text-muted-foreground">
          <span className={cn("size-1.5 rounded-full", n === "bridge" ? "bg-info" : "bg-success")} />
          {n}
        </Badge>
      ))}
    </div>
  );
}