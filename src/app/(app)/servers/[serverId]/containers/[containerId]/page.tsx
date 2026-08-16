import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveServerProvider } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import type { ServerView } from "@/lib/servers/types";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { ContainerDetail } from "@/components/containers/container-detail";
import { DockerUnavailable, ErrorState } from "@/components/docker/error-state";
import { PageHeader } from "@/components/docker/page-header";
import { ServerPageHeader } from "@/components/servers/server-page-header";
import { isValidContainerId } from "@/lib/docker/validate";
import type { Container } from "@/lib/docker/types";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ serverId: string; containerId: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { containerId } = await params;
  return { title: `Container ${containerId}` };
}

export default async function ServerContainerDetailPage({ params }: PageProps) {
  await requirePageAuth();
  const { serverId, containerId } = await params;
  return (
    <Suspense fallback={<ContainerDetailSkeleton />}>
      <ContainerLoader serverId={serverId} containerId={containerId} />
    </Suspense>
  );
}

async function ContainerLoader({ serverId, containerId }: { serverId: string; containerId: string }) {
  if (!isValidContainerId(containerId)) notFound();

  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);

  let view: ServerView | undefined;
  let provider;
  try {
    ({ view, provider } = await resolveServerProvider(db, config, serverId));
  } catch (e) {
    if (e instanceof ServerError) {
      if (e.status === 404) redirect("/");
      return (
        <div className="space-y-6">
          <PageHeader title="Server unavailable" description={view?.name ?? "Docker server"} />
          <ErrorState detail={e.message} />
        </div>
      );
    }
    throw e;
  }
  if (!view || !provider) redirect("/");

  let container: Container | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    container = await provider.getContainer(containerId);
    if (!container) notFound();
  } catch (e) {
    error = {
      code: e instanceof Error && "code" in e ? String((e as { code: string }).code) : "INTERNAL_ERROR",
      message: e instanceof Error ? e.message : "An unexpected error occurred.",
    };
  }

  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      {container ? (
        <ContainerDetail container={container} serverId={serverId} />
      ) : error?.code === "DOCKER_UNAVAILABLE" ? (
        <DockerUnavailable detail={error?.message} />
      ) : (
        <ErrorState detail={error?.message} />
      )}
    </div>
  );
}

function ContainerDetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <Skeleton className="size-11 rounded-xl" />
        <div className="space-y-2">
          <Skeleton className="h-6 w-64" />
          <Skeleton className="h-4 w-40" />
        </div>
      </div>
      <div className="flex gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-24 rounded-lg" />
        ))}
      </div>
      <Card>
        <CardContent className="space-y-3 p-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-5 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  );
}