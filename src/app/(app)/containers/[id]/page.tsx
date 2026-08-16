import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { getDockerProvider } from "@/lib/docker";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { ContainerDetail } from "@/components/containers/container-detail";
import { DockerUnavailable, ErrorState } from "@/components/docker/error-state";
import { isValidContainerId } from "@/lib/docker/validate";
import type { Container } from "@/lib/docker/types";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

interface PageProps {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  return { title: `Container ${id}` };
}

export default async function ContainerDetailPage({ params }: PageProps) {
  await requirePageAuth();
  const { id } = await params;
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}/containers/${id}`);
  return (
    <Suspense fallback={<ContainerDetailSkeleton />}>
      <ContainerLoader id={id} />
    </Suspense>
  );
}

async function ContainerLoader({ id }: { id: string }) {
  if (!isValidContainerId(id)) notFound();

  let container: Container | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    container = await getDockerProvider().getContainer(id);
    if (!container) notFound();
  } catch (e) {
    error = {
      code: e instanceof Error && "code" in e ? String((e as { code: string }).code) : "INTERNAL_ERROR",
      message: e instanceof Error ? e.message : "An unexpected error occurred.",
    };
  }

  if (container) return <ContainerDetail container={container} />;

  return error?.code === "DOCKER_UNAVAILABLE" ? (
    <DockerUnavailable detail={error?.message} />
  ) : (
    <ErrorState detail={error?.message} />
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