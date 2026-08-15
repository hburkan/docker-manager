import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { PortMapping } from "@/lib/docker/types";

export function formatPort(port: PortMapping): string {
  const host = port.ip ? `${port.ip}:` : "";
  const published = port.publicPort !== null ? `${host}${port.publicPort}` : "";
  return published ? `${published}→${port.privatePort}/${port.type}` : `${port.privatePort}/${port.type}`;
}

interface PortBadgeProps {
  ports: PortMapping[];
  max?: number;
  className?: string;
}

export function PortBadge({ ports, max = 3, className }: PortBadgeProps) {
  if (ports.length === 0) return <span className="text-muted-foreground">—</span>;
  const visible = ports.slice(0, max);
  const extra = ports.length - visible.length;
  return (
    <span className={cn("flex flex-wrap items-center gap-1", className)}>
      {visible.map((p, i) => (
        <Badge
          key={`${p.publicPort ?? "none"}-${p.privatePort}-${i}`}
          variant="outline"
          className="h-5 px-1.5 font-mono text-[11px] font-normal text-muted-foreground"
        >
          {formatPort(p)}
        </Badge>
      ))}
      {extra > 0 && (
        <Badge variant="outline" className="h-5 px-1.5 font-mono text-[11px] font-normal text-muted-foreground">
          +{extra}
        </Badge>
      )}
    </span>
  );
}