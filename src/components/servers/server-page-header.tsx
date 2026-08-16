import { ServerStatusBadge } from "@/components/servers/server-status-badge";
import type { ServerStatus } from "@/lib/servers/types";

export function ServerPageHeader({ name, status }: { name: string; status: ServerStatus }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{name}</span>
      <ServerStatusBadge status={status} />
    </div>
  );
}