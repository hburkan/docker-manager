import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveServerProvider } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import type { ServerView } from "@/lib/servers/types";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { NetworksView } from "@/components/networks/networks-view";
import { PageWithError, TablePageSkeleton, errorFrom } from "@/components/docker/page-frames";
import { ServerPageHeader } from "@/components/servers/server-page-header";
import type { DockerNetwork } from "@/lib/docker/types";

export const dynamic = "force-dynamic";

export default async function ServerNetworksPage({ params }: { params: Promise<{ serverId: string }> }) {
  await requirePageAuth();
  const { serverId } = await params;
  return (
    <Suspense fallback={<TablePageSkeleton description="Networks this host participates in" />}>
      <Networks serverId={serverId} />
    </Suspense>
  );
}

async function Networks({ serverId }: { serverId: string }) {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);

  let view: ServerView | undefined;
  let provider;
  try {
    ({ view, provider } = await resolveServerProvider(db, config, serverId));
  } catch (e) {
    if (e instanceof ServerError) {
      if (e.status === 404) redirect("/");
      return <PageWithError title="Server unavailable" description={view?.name ?? "Docker server"} error={{ code: e.code, message: e.message }} />;
    }
    throw e;
  }
  if (!view || !provider) redirect("/");

  let networks: DockerNetwork[] | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    networks = await provider.listNetworks();
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !networks) {
    return (
      <div className="space-y-4">
        <ServerPageHeader name={view.name} status={view.status} />
        <PageWithError title="Networks" description="Networks this host participates in" error={error} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      <div className="space-y-6">
        <PageHeader
          title="Networks"
          description={`${networks.length} network${networks.length === 1 ? "" : "s"} on this host`}
          actions={<RefreshButton />}
        />
        <NetworksView networks={networks} />
      </div>
    </div>
  );
}