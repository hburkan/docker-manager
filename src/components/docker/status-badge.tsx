import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ContainerState, HealthStatus } from "@/lib/docker/types";

type Tone = "success" | "warning" | "error" | "neutral" | "info";

const TONES: Record<Tone, string> = {
  success: "border-success/30 bg-success/10 text-success",
  warning: "border-warning/30 bg-warning/10 text-warning",
  error: "border-error/30 bg-error/10 text-error",
  neutral: "border-border bg-muted text-muted-foreground",
  info: "border-info/30 bg-info/10 text-info",
};

function dotClass(tone: Tone): string {
  switch (tone) {
    case "success":
      return "bg-success";
    case "warning":
      return "bg-warning";
    case "error":
      return "bg-error";
    case "info":
      return "bg-info";
    default:
      return "bg-muted-foreground";
  }
}

function StateBadge({ state }: { state: ContainerState }) {
  const map: Record<ContainerState, { label: string; tone: Tone }> = {
    running: { label: "Running", tone: "success" },
    exited: { label: "Stopped", tone: "neutral" },
    paused: { label: "Paused", tone: "warning" },
    restarting: { label: "Restarting", tone: "warning" },
    created: { label: "Created", tone: "neutral" },
    removing: { label: "Removing", tone: "neutral" },
    dead: { label: "Dead", tone: "error" },
    unknown: { label: "Unknown", tone: "neutral" },
  };
  const { label, tone } = map[state] ?? map.unknown;
  return <Pill label={label} tone={tone} />;
}

function HealthBadge({ health }: { health: HealthStatus }) {
  const map: Record<HealthStatus, { label: string; tone: Tone }> = {
    healthy: { label: "Healthy", tone: "success" },
    unhealthy: { label: "Unhealthy", tone: "error" },
    starting: { label: "Starting", tone: "warning" },
    none: { label: "Running", tone: "success" },
  };
  const { label, tone } = map[health] ?? map.none;
  return <Pill label={label} tone={tone} pulse={health === "starting"} />;
}

function Pill({ label, tone, pulse }: { label: string; tone: Tone; pulse?: boolean }) {
  return (
    <Badge variant="outline" className={cn("h-5 gap-1.5 px-1.5 font-medium", TONES[tone])}>
      <span className={cn("size-1.5 rounded-full", dotClass(tone), pulse && "animate-pulse")} />
      {label}
    </Badge>
  );
}

interface StatusBadgeProps {
  state: ContainerState;
  health?: HealthStatus;
}

export function StatusBadge({ state, health }: StatusBadgeProps) {
  const hasHealth = health && health !== "none";
  if (hasHealth && state === "running") {
    return <HealthBadge health={health as HealthStatus} />;
  }
  return <StateBadge state={state} />;
}