"use client";

import Link from "next/link";
import {
  Boxes,
  HardDrive,
  Network as NetworkIcon,
  Server,
  CircleStop,
  HeartPulse,
  ChevronRight,
  Cpu,
  MemoryStick,
  Container as ContainerIcon,
} from "lucide-react";
import { useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatBytes, formatUptime } from "@/lib/format";
import type { Container, DockerNetwork, DockerSystemInfo, Image, Volume } from "@/lib/docker/types";
import { groupComposeProjects } from "@/lib/docker/compose";
import { MetricCard } from "@/components/docker/metric-card";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { DockerUnavailable, ErrorState } from "@/components/docker/error-state";
import { ContainersTable } from "@/components/containers/containers-table";

export interface DashboardData {
  system: DockerSystemInfo | null;
  containers: Container[];
  images: Image[];
  volumes: Volume[];
  networks: DockerNetwork[];
}

export interface DashboardError {
  code: string;
  message: string;
}

interface DashboardViewProps {
  data: DashboardData | null;
  error?: DashboardError | null;
}

export function DashboardView({ data, error }: DashboardViewProps) {
  if (error || !data) {
    return error?.code === "DOCKER_UNAVAILABLE" ? (
      <DockerUnavailable detail={error.message} />
    ) : (
      <ErrorState detail={error?.message} />
    );
  }

  return <Dashboard data={data} />;
}

function Dashboard({ data }: { data: DashboardData }) {
  const { system, containers } = data;
  const projects = useMemo(() => groupComposeProjects(containers), [containers]);

  const running = containers.filter((c) => c.running);
  const stopped = containers.filter((c) => !c.running);
  const unhealthy = containers.filter((c) => c.health === "unhealthy");
  const standalone = containers.filter((c) => !c.compose.project);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dashboard"
        description={
          system
            ? `${system.operatingSystem ?? "Linux"} host overview and application health`
            : undefined
        }
        actions={<RefreshButton />}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        <MetricCard
          label="Running"
          value={running.length}
          hint={`${containers.length} total`}
          icon={ContainerIcon}
          tone="success"
        />
        <MetricCard label="Stopped" value={stopped.length} icon={CircleStop} />
        <MetricCard
          label="Unhealthy"
          value={unhealthy.length}
          icon={HeartPulse}
          tone={unhealthy.length > 0 ? "error" : "default"}
        />
        <MetricCard label="Images" value={data.images.length} icon={Boxes} tone="info" />
        <MetricCard label="Volumes" value={data.volumes.length} icon={HardDrive} />
        <MetricCard label="Networks" value={data.networks.length} icon={NetworkIcon} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {system && (
          <Card className="lg:col-span-2">
            <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
              <CardTitle className="flex items-center gap-2 text-sm font-semibold">
                <Server className="size-4 text-muted-foreground" />
                System overview
              </CardTitle>
              <Badge variant="outline" className="font-mono font-normal text-muted-foreground">
                Docker {system.serverVersion}
              </Badge>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <InfoRow label="Hostname" value={system.hostname} mono />
              <InfoRow label="Operating system" value={system.operatingSystem ?? "—"} />
              <InfoRow label="Kernel" value={system.kernelVersion ?? "—"} mono />
              <InfoRow label="Architecture" value={system.arch ?? "—"} />
              <InfoRow
                label="CPU"
                value={
                  <span className="inline-flex items-center gap-1.5">
                    <Cpu className="size-3.5 text-muted-foreground" />
                    {system.cpuCount} cores
                  </span>
                }
              />
              <InfoRow
                label="Memory"
                value={
                  <span className="inline-flex items-center gap-1.5">
                    <MemoryStick className="size-3.5 text-muted-foreground" />
                    {formatBytes(system.totalMemoryBytes)}
                  </span>
                }
              />
              <InfoRow label="Storage driver" value={system.storageDriver ?? "—"} mono />
              <InfoRow label="Docker root" value={system.dockerRootDir ?? "—"} mono />
              <InfoRow label="Uptime" value={formatUptime(system.uptimeSeconds)} />
              <InfoRow
                label="API version"
                value={<span className="font-mono">{system.apiVersion ?? "—"}</span>}
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <HeartPulse className="size-4 text-muted-foreground" />
              Container health
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 text-sm">
            <HealthRow label="Running" count={running.length} dot="bg-success" />
            <HealthRow label="Stopped" count={stopped.length} dot="bg-muted-foreground" />
            <HealthRow
              label="Unhealthy"
              count={unhealthy.length}
              dot="bg-error"
              tone={unhealthy.length > 0 ? "text-error" : undefined}
            />
            <div className="!mt-3 border-t pt-3">
              <HealthRow label="Compose projects" count={projects.length} dot="bg-info" />
              <HealthRow label="Standalone containers" count={standalone.length} dot="bg-muted-foreground" />
            </div>
          </CardContent>
        </Card>
      </div>

      <ContainersTable
        containers={containers}
        title="Applications"
        emptyAction={
          <Link href="/compose">
            <Badge variant="outline" className="gap-1">
              Browse Compose projects <ChevronRight className="size-3" />
            </Badge>
          </Link>
        }
      />
    </div>
  );
}

function InfoRow({ label, value, mono }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 truncate text-right text-xs font-medium", mono && "font-mono")}>
        {value}
      </dd>
    </div>
  );
}

function HealthRow({ label, count, dot, tone }: { label: string; count: number; dot: string; tone?: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-muted-foreground">
        <span className={cn("size-2 rounded-full", dot)} aria-hidden />
        {label}
      </span>
      <span className={cn("font-mono text-sm font-medium", tone ?? "text-foreground")}>{count}</span>
    </div>
  );
}