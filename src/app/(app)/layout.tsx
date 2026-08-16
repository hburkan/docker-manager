import { RefreshProvider } from "@/components/refresh-provider";
import { AppShell } from "@/components/layout/app-shell";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { ensureDefaultServer } from "@/lib/servers/bootstrap";
import { listServers } from "@/lib/servers/repository";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  ensureDefaultServer(db);
  const servers = listServers(db).map((s) => ({ id: s.id, name: s.name, status: s.status }));
  return (
    <RefreshProvider>
      <AppShell servers={servers}>{children}</AppShell>
    </RefreshProvider>
  );
}