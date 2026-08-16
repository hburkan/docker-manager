import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDockerProvider } from "@/lib/docker";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";
import { MetricCardSkeleton } from "@/components/docker/metric-card";
import { DashboardView, type DashboardData, type DashboardError } from "@/components/dashboard/dashboard-view";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  await requirePageAuth();
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}`);
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <DashboardDataLoader />
    </Suspense>
  );
}

async function DashboardDataLoader() {
  let data: DashboardData | null = null;
  let error: DashboardError | null = null;

  try {
    const provider = getDockerProvider();
    const [system, containers, images, volumes, networks] = await Promise.all([
      provider.getSystemInfo(),
      provider.listContainers(),
      provider.listImages(),
      provider.listVolumes(),
      provider.listNetworks(),
    ]);
    data = { system, containers, images, volumes, networks };
  } catch (e) {
    error = {
      code: e instanceof Error && "code" in e ? String((e as { code: string }).code) : "INTERNAL_ERROR",
      message: e instanceof Error ? e.message : "An unexpected error occurred.",
    };
  }

  return <DashboardView data={data} error={error} />;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-4 w-64" />
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, i) => (
          <MetricCardSkeleton key={i} />
        ))}
      </div>
      <Card>
        <CardContent className="space-y-3 p-4">
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </CardContent>
      </Card>
    </div>
  );
}