import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDockerProvider } from "@/lib/docker";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { DockerUnavailable, ErrorState } from "@/components/docker/error-state";
import { ContainersTable } from "@/components/containers/containers-table";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import type { Container } from "@/lib/docker/types";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function ContainersPage() {
  await requirePageAuth();
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}/containers`);
  return (
    <Suspense fallback={<ContainersSkeleton />}>
      <Containers />
    </Suspense>
  );
}

async function Containers() {
  let containers: Container[] | null = null;
  let error: { code: string; message: string } | null = null;

  try {
    containers = await getDockerProvider().listContainers();
  } catch (e) {
    error = {
      code: e instanceof Error && "code" in e ? String((e as { code: string }).code) : "INTERNAL_ERROR",
      message: e instanceof Error ? e.message : "An unexpected error occurred.",
    };
  }

  if (error || !containers) {
    return error?.code === "DOCKER_UNAVAILABLE" ? (
      <PageWithError title="Containers" description="All containers running on this host">
        <DockerUnavailable detail={error?.message} />
      </PageWithError>
    ) : (
      <PageWithError title="Containers" description="All containers running on this host">
        <ErrorState detail={error?.message} />
      </PageWithError>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Containers"
        description={`${containers.length} container${containers.length === 1 ? "" : "s"} running on this host`}
        actions={<RefreshButton />}
      />
      <ContainersTable containers={containers} />
    </div>
  );
}

function PageWithError({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-6">
      <PageHeader title={title} description={description} />
      {children}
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