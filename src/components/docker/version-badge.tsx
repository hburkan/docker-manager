import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatBytes } from "@/lib/format";

interface VersionBadgeProps {
  version?: string | null;
  digest?: string | null;
  className?: string;
}

export function VersionBadge({ version, digest, className }: VersionBadgeProps) {
  const label = version ?? digest;
  if (!label) return <span className="text-muted-foreground">—</span>;
  return (
    <Badge
      variant="outline"
      className={cn("h-5 max-w-[180px] px-1.5 font-mono font-normal text-muted-foreground", className)}
    >
      <span className="truncate">{label}</span>
    </Badge>
  );
}

export function SizeBadge({ sizeBytes }: { sizeBytes: number }) {
  return (
    <Badge variant="outline" className="h-5 px-1.5 font-mono font-normal text-muted-foreground">
      {formatBytes(sizeBytes)}
    </Badge>
  );
}