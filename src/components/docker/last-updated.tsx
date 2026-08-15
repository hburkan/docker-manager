"use client";

import { Clock } from "lucide-react";
import { useRelativeTime } from "@/hooks/use-relative-time";

export function LastUpdated({ timestamp }: { timestamp: string }) {
  const relative = useRelativeTime(timestamp);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      <Clock className="size-3.5" />
      Updated {relative}
    </span>
  );
}