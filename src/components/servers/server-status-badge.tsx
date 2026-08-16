import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { ServerStatus } from "@/lib/servers/types";

type Tone = "success" | "error" | "neutral" | "warning";

const TONES: Record<ServerStatus, { label: string; tone: Tone; className: string; dot: string }> = {
  UNKNOWN: { label: "Unknown", tone: "neutral", className: "border-border bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
  ONLINE: { label: "Online", tone: "success", className: "border-success/30 bg-success/10 text-success", dot: "bg-success" },
  OFFLINE: { label: "Offline", tone: "neutral", className: "border-border bg-muted text-muted-foreground", dot: "bg-muted-foreground" },
  ERROR: { label: "Error", tone: "error", className: "border-error/30 bg-error/10 text-error", dot: "bg-error" },
  DISABLED: { label: "Disabled", tone: "warning", className: "border-warning/30 bg-warning/10 text-warning", dot: "bg-warning" },
};

export function ServerStatusBadge({ status, className }: { status: ServerStatus; className?: string }) {
  const { label, className: toneClass, dot } = TONES[status] ?? TONES.UNKNOWN;
  return (
    <Badge variant="outline" className={cn("h-5 gap-1.5 px-1.5 font-medium", toneClass, className)}>
      <span className={cn("size-1.5 rounded-full", dot)} />
      {label}
    </Badge>
  );
}