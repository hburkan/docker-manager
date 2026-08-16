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
import { ComposeView } from "@/components/compose/compose-view";
import { PageWithError, errorFrom } from "@/components/docker/page-frames";
import { ServerPageHeader } from "@/components/servers/server-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { ComposeProject, Container } from "@/lib/docker/types";

export const dynamic = "force-dynamic";

export default async function ServerComposePage({ params }: { params: Promise<{ serverId: string }> }) {
  await requirePageAuth();
  const { serverId } = await params;
  return (
    <Suspense fallback={<ComposeSkeleton />}>
      <Compose serverId={serverId} />
    </Suspense>
  );
}

async function Compose({ serverId }: { serverId: string }) {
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

  let projects: ComposeProject[] | null = null;
  let standalone: Container[] | null = null;
  let error: { code: string; message: string } | null = null;

  try {
    [projects, standalone] = await Promise.all([
      provider.getComposeProjects(),
      provider.getStandaloneContainers(),
    ]);
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !projects || !standalone) {
    return (
      <div className="space-y-4">
        <ServerPageHeader name={view.name} status={view.status} />
        <PageWithError title="Compose projects" description="Projects and standalone containers" error={error} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      <div className="space-y-6">
        <PageHeader
          title="Compose projects"
          description={`${projects.length} project${projects.length === 1 ? "" : "s"} and ${standalone.length} standalone container${standalone.length === 1 ? "" : "s"}`}
          actions={<RefreshButton />}
        />
        <ComposeView projects={projects} standalone={standalone} />
      </div>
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