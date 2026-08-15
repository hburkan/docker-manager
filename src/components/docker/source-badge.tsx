import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { AppSource } from "@/lib/docker/types";

const SOURCE_STYLES: Record<AppSource, string> = {
  aapanel: "border-[color:var(--source-aapanel)]/30 bg-[color:var(--source-aapanel)]/10 text-[color:var(--source-aapanel)]",
  compose: "border-info/30 bg-info/10 text-info",
  standalone: "border-border bg-muted text-muted-foreground",
  unknown: "border-border bg-muted text-muted-foreground",
};

const SOURCE_LABELS: Record<AppSource, string> = {
  aapanel: "aaPanel",
  compose: "Docker Compose",
  standalone: "Standalone",
  unknown: "Unknown",
};

export function SourceBadge({ source, hasCompose }: { source: AppSource; hasCompose?: boolean }) {
  return (
    <Badge variant="outline" className={cn("h-5 px-1.5 font-medium", SOURCE_STYLES[source])}>
      {hasCompose && source === "aapanel" ? "aaPanel" : SOURCE_LABELS[source]}
    </Badge>
  );
}