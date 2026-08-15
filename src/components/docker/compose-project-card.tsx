import Link from "next/link";
import { Layers, FolderOpen, Boxes } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./status-badge";
import { SourceBadge } from "./source-badge";
import { AppIcon } from "./app-icon";
import type { ComposeProject, ComposeProjectStatus } from "@/lib/docker/types";

const STATUS_TONE: Record<ComposeProjectStatus, { label: string; className: string }> = {
  running: { label: "Running", className: "text-success" },
  partial: { label: "Partial", className: "text-warning" },
  degraded: { label: "Degraded", className: "text-error" },
  stopped: { label: "Stopped", className: "text-muted-foreground" },
};

interface ComposeProjectCardProps {
  project: ComposeProject;
}

export function ComposeProjectCard({ project }: ComposeProjectCardProps) {
  const tone = STATUS_TONE[project.status];
  return (
    <Card className="h-full transition-colors hover:bg-accent/40">
      <CardContent className="flex h-full flex-col gap-3 p-4">
        <div className="flex items-start gap-3">
          <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-info/10 text-info">
            <Layers className="size-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <h3 className="truncate text-sm font-semibold">{project.name}</h3>
              <SourceBadge source={project.source} hasCompose />
            </div>
            {project.workingDir && (
              <p className="mt-0.5 flex items-center gap-1 truncate text-xs text-muted-foreground">
                <FolderOpen className="size-3 shrink-0" />
                {project.workingDir}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span className={cn("inline-flex items-center gap-1.5 font-medium", tone.className)}>
            {project.runningCount}/{project.containerCount} running
          </span>
          {project.version && <span>Compose v{project.version}</span>}
          {project.composeFile && (
            <span className="inline-flex max-w-[220px] items-center gap-1.5">
              <Boxes className="size-3.5 shrink-0" />
              <span className="truncate">{project.composeFile}</span>
            </span>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {project.services.map((s) => (
            <Link
              key={s.containerId}
              href={`/containers/${s.containerId.slice(0, 12)}`}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-md border bg-background/50 px-1.5 py-1 text-xs transition-colors hover:border-ring",
                !s.running && "opacity-60"
              )}
            >
              <AppIcon name={s.name} className="size-5 rounded-md" />
              <span className="max-w-[120px] truncate font-medium">{s.name}</span>
              <StatusBadge state={s.state} health={s.health} />
            </Link>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}