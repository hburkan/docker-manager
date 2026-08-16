import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDockerProvider } from "@/lib/docker";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { VolumesView } from "@/components/volumes/volumes-view";
import { PageWithError, TablePageSkeleton, errorFrom } from "@/components/docker/page-frames";
import type { Volume } from "@/lib/docker/types";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function VolumesPage() {
  await requirePageAuth();
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}/volumes`);
  return (
    <Suspense fallback={<TablePageSkeleton description="Persistent storage on this host" />}>
      <Volumes />
    </Suspense>
  );
}

async function Volumes() {
  let volumes: Volume[] | null = null;
  let error: { code: string; message: string } | null = null;

  try {
    volumes = await getDockerProvider().listVolumes();
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !volumes) {
    return (
      <PageWithError title="Volumes" description="Persistent storage on this host" error={error} />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Volumes"
        description={`${volumes.length} volume${volumes.length === 1 ? "" : "s"} on this host`}
        actions={<RefreshButton />}
      />
      <VolumesView volumes={volumes} />
    </div>
  );
}