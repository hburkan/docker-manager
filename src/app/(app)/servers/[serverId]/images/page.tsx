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
import { ImagesView } from "@/components/images/images-view";
import { PageWithError, TablePageSkeleton, errorFrom } from "@/components/docker/page-frames";
import { ServerPageHeader } from "@/components/servers/server-page-header";
import type { Image } from "@/lib/docker/types";

export const dynamic = "force-dynamic";

export default async function ServerImagesPage({ params }: { params: Promise<{ serverId: string }> }) {
  await requirePageAuth();
  const { serverId } = await params;
  return (
    <Suspense fallback={<TablePageSkeleton description="All images stored on this host" />}>
      <Images serverId={serverId} />
    </Suspense>
  );
}

async function Images({ serverId }: { serverId: string }) {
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

  let images: Image[] | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    images = await provider.listImages();
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !images) {
    return (
      <div className="space-y-4">
        <ServerPageHeader name={view.name} status={view.status} />
        <PageWithError title="Images" description="All images stored on this host" error={error} />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      <div className="space-y-6">
        <PageHeader
          title="Images"
          description={`${images.length} image${images.length === 1 ? "" : "s"} stored on this host`}
          actions={<RefreshButton />}
        />
        <ImagesView images={images} />
      </div>
    </div>
  );
}