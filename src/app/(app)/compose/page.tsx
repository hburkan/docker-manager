import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDockerProvider } from "@/lib/docker";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { ComposeView } from "@/components/compose/compose-view";
import { PageWithError, errorFrom } from "@/components/docker/page-frames";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { ComposeProject, Container } from "@/lib/docker/types";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function ComposePage() {
  await requirePageAuth();
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}/compose`);
  return (
    <Suspense fallback={<ComposeSkeleton />}>
      <Compose />
    </Suspense>
  );
}

async function Compose() {
  let projects: ComposeProject[] | null = null;
  let standalone: Container[] | null = null;
  let error: { code: string; message: string } | null = null;

  try {
    const provider = getDockerProvider();
    [projects, standalone] = await Promise.all([
      provider.getComposeProjects(),
      provider.getStandaloneContainers(),
    ]);
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !projects || !standalone) {
    return (
      <PageWithError title="Compose projects" description="Projects and standalone containers" error={error} />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Compose projects"
        description={`${projects.length} project${projects.length === 1 ? "" : "s"} and ${standalone.length} standalone container${standalone.length === 1 ? "" : "s"}`}
        actions={<RefreshButton />}
      />
      <ComposeView projects={projects} standalone={standalone} />
    </div>
  );
}

function ComposeSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="space-y-3 p-4">
              <Skeleton className="h-6 w-40" />
              <Skeleton className="h-4 w-56" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}