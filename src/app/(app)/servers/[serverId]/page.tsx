import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveServerProvider } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import type { ServerView } from "@/lib/servers/types";
import { DashboardView, type DashboardData } from "@/components/dashboard/dashboard-view";
import { ServerPageHeader } from "@/components/servers/server-page-header";
import { PageWithError } from "@/components/docker/page-frames";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function ServerDashboardPage({ params }: { params: Promise<{ serverId: string }> }) {
  await requirePageAuth();
  const { serverId } = await params;
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Loader serverId={serverId} />
    </Suspense>
  );
}

async function Loader({ serverId }: { serverId: string }) {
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
        <PageWithError
          title="Server unavailable"
          description={view?.name ?? "Docker server"}
          error={{ code: e.code, message: e.message }}
        />
      );
    }
    throw e;
  }

  if (!view || !provider) redirect("/");

  let data: DashboardData | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    const [system, containers, images, volumes, networks] = await Promise.all([
      provider.getSystemInfo(),
      provider.listContainers(),
      provider.listImages(),
      provider.listVolumes(),
      provider.listNetworks(),
    ]);
    data = { system, containers, images, volumes, networks };
  } catch (e2) {
    error = {
      code: e2 instanceof Error && "code" in e2 ? String((e2 as { code: string }).code) : "INTERNAL_ERROR",
      message: e2 instanceof Error ? e2.message : "An unexpected error occurred.",
    };
  }

  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      <DashboardView data={data} error={error} />
    </div>
  );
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
          <Skeleton key={i} className="h-24 w-full" />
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