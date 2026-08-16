import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDockerProvider } from "@/lib/docker";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { NetworksView } from "@/components/networks/networks-view";
import { PageWithError, TablePageSkeleton, errorFrom } from "@/components/docker/page-frames";
import type { DockerNetwork } from "@/lib/docker/types";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function NetworksPage() {
  await requirePageAuth();
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}/networks`);
  return (
    <Suspense fallback={<TablePageSkeleton description="Networks this host participates in" />}>
      <Networks />
    </Suspense>
  );
}

async function Networks() {
  let networks: DockerNetwork[] | null = null;
  let error: { code: string; message: string } | null = null;

  try {
    networks = await getDockerProvider().listNetworks();
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !networks) {
    return (
      <PageWithError title="Networks" description="Networks this host participates in" error={error} />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Networks"
        description={`${networks.length} network${networks.length === 1 ? "" : "s"} on this host`}
        actions={<RefreshButton />}
      />
      <NetworksView networks={networks} />
    </div>
  );
}