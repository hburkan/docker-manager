import { requirePageAuth } from "@/lib/auth/require";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { listServerViews } from "@/lib/servers/service";
import { canManageServers } from "@/lib/servers/authorization";
import { ServerManagement } from "@/components/servers/server-management";
import { PageHeader } from "@/components/docker/page-header";

export const dynamic = "force-dynamic";

export default async function ServerManagementPage() {
  const session = await requirePageAuth();
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  const servers = listServerViews(db);
  const isAdmin = canManageServers(session.user);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Docker Servers"
        description="Configure the Docker Engines this installation can monitor"
      />
      {!isAdmin && <p className="text-sm text-muted-foreground">Only administrators can manage servers.</p>}
      <ServerManagement servers={servers} isAdmin={isAdmin} />
    </div>
  );
}
