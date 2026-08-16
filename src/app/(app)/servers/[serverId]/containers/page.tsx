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
import { DockerUnavailable, ErrorState } from "@/components/docker/error-state";
import { ContainersTable } from "@/components/containers/containers-table";
import { ServerPageHeader } from "@/components/servers/server-page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Container } from "@/lib/docker/types";

export const dynamic = "force-dynamic";

export default async function ServerContainersPage({ params }: { params: Promise<{ serverId: string }> }) {
  await requirePageAuth();
  const { serverId } = await params;
  return (
    <Suspense fallback={<ContainersSkeleton />}>
      <Containers serverId={serverId} />
    </Suspense>
  );
}

async function Containers({ serverId }: { serverId: string }) {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);

  let view: ServerView | undefined;
  let provider;
  try {
    ({ view, provider } = await resolveServerProvider(db, config, serverId));
  } catch (e) {
    if (e instanceof ServerError) {
      if (e.status === 404) redirect("/");
      return <ServerErrorState title="Server unavailable" description={view?.name ?? "Docker server"} message={e.message} code={e.code} />;
    }
    throw e;
  }

  if (!view || !provider) redirect("/");

  let containers: Container[] | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    containers = await provider.listContainers();
  } catch (e) {
    error = {
      code: e instanceof Error && "code" in e ? String((e as { code: string }).code) : "INTERNAL_ERROR",
      message: e instanceof Error ? e.message : "An unexpected error occurred.",
    };
  }

  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      {error || !containers ? (
        error?.code === "DOCKER_UNAVAILABLE" ? (
          <ServerErrorState title="Containers" description={`All containers running on ${view.name}`} message={error?.message} code={error?.code} />
        ) : (
          <ServerErrorState title="Containers" description={`All containers running on ${view.name}`} message={error?.message} code={error?.code} />
        )
      ) : (
        <div className="space-y-6">
          <PageHeader
            title="Containers"
            description={`${containers.length} container${containers.length === 1 ? "" : "s"} running on this host`}
            actions={<RefreshButton />}
          />
          <ContainersTable containers={containers} />
        </div>
      )}
    </div>
  );
}

function ServerErrorState({ title, description, message, code }: { title: string; description: string; message?: string; code?: string }) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      {code === "DOCKER_UNAVAILABLE" ? <DockerUnavailable detail={message} /> : <ErrorState detail={message} />}
    </div>
  );
}

function ContainersSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <Card>
        <CardContent className="space-y-3 p-4">
          <Skeleton className="h-8 w-full" />
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}