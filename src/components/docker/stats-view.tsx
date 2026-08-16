"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Cpu, MemoryStick, Network, HardDrive, Loader2, AlertCircle } from "lucide-react";
import { fetchApi } from "@/lib/api-client";
import { formatBytes, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useRefresh } from "@/components/refresh-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MetricCard } from "./metric-card";
import { UsageBar } from "./usage-bar";
import type { ContainerStats } from "@/lib/docker/types";

interface StatsViewProps {
  containerId: string;
  serverId?: string;
  className?: string;
}

export function StatsView({ containerId, serverId, className }: StatsViewProps) {
  const { version } = useRefresh();
  const [stats, setStats] = useState<ContainerStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);

  const load = useCallback(async (): Promise<ContainerStats> => {
    const base = serverId
      ? `/api/servers/${serverId}/containers/${containerId}`
      : `/api/containers/${containerId}`;
    return await fetchApi<ContainerStats>(`${base}/stats`);
  }, [containerId, serverId]);

  useEffect(() => {
    let active = true;
    load()
      .then((res) => {
        if (!active) return;
        setStats(res);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load stats.");
      });
    return () => {
      active = false;
    };
  }, [load, version]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      load()
        .then((res) => {
          setStats(res);
          setError(null);
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : "Failed to load stats.");
        });
    }, 5000);
    return () => clearInterval(id);
  }, [live, load]);

  if (error) {
    return (
      <div className={cn("flex items-center gap-2 rounded-lg border border-error/30 bg-error/5 p-4 text-sm text-error", className)}>
        <AlertCircle className="size-4 shrink-0" />
        {error}
      </div>
    );
  }

  if (!stats) {
    return (
      <div className={cn("flex items-center gap-2 p-4 text-sm text-muted-foreground", className)}>
        <Loader2 className="size-4 animate-spin" />
        Loading stats…
      </div>
    );
  }

  const cpuTone = stats.cpuUsage != null && stats.cpuUsage > 85 ? "error" : stats.cpuUsage != null && stats.cpuUsage > 60 ? "warning" : "default";
  const memTone = stats.memoryPercent != null && stats.memoryPercent > 85 ? "error" : stats.memoryPercent != null && stats.memoryPercent > 60 ? "warning" : "default";
  const memUsed = stats.memoryUsageBytes != null ? formatBytes(stats.memoryUsageBytes) : "—";
  const memLimit = stats.memoryLimitBytes != null ? formatBytes(stats.memoryLimitBytes) : "—";
  const pids = stats.pids != null ? String(stats.pids) : "—";

  return (
    <div className={cn("space-y-4", className)}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <MetricCard
          label="CPU usage"
          value={formatPercent(stats.cpuUsage)}
          hint={stats.cpuUsage != null && stats.cpuUsage > 0 ? "of a single core" : "idle"}
          icon={Cpu}
          tone={cpuTone}
        />
        <MetricCard
          label="Memory"
          value={memUsed}
          hint={stats.memoryLimitBytes != null ? `of ${memLimit}` : undefined}
          icon={MemoryStick}
          tone={memTone}
        />
        <MetricCard label="Processes" value={pids} hint="in this container" icon={Activity} tone="info" />
      </div>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
          <CardTitle className="text-sm font-semibold">Resource usage</CardTitle>
          <Button type="button" variant="outline" size="sm" onClick={() => setLive((v) => !v)}>
            {live ? "Pause" : "Resume"}
          </Button>
        </CardHeader>
        <CardContent className="space-y-4">
          <UsageBar
            label="CPU"
            value={stats.cpuUsage ?? 0}
            display={formatPercent(stats.cpuUsage)}
            tone={cpuTone}
          />
          <UsageBar
            label="Memory"
            value={stats.memoryPercent ?? 0}
            display={`${memUsed} / ${memLimit}`}
            tone={memTone}
          />
          <div className="grid grid-cols-1 gap-4 border-t pt-4 sm:grid-cols-2">
            <div className="flex items-center gap-3">
              <Network className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 text-xs">
                <p className="text-muted-foreground">Network I/O</p>
                <p className="mt-0.5 font-mono text-sm">
                  {stats.networkRxBytes != null ? formatBytes(stats.networkRxBytes) : "—"} in
                  <span className="text-muted-foreground"> / </span>
                  {stats.networkTxBytes != null ? formatBytes(stats.networkTxBytes) : "—"} out
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <HardDrive className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 text-xs">
                <p className="text-muted-foreground">Block I/O</p>
                <p className="mt-0.5 font-mono text-sm">
                  {stats.blockReadBytes != null ? formatBytes(stats.blockReadBytes) : "—"} read
                  <span className="text-muted-foreground"> / </span>
                  {stats.blockWriteBytes != null ? formatBytes(stats.blockWriteBytes) : "—"} written
                </p>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}