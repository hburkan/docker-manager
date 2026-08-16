import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getDockerProvider } from "@/lib/docker";
import { PageHeader } from "@/components/docker/page-header";
import { RefreshButton } from "@/components/docker/refresh-button";
import { ImagesView } from "@/components/images/images-view";
import { PageWithError, TablePageSkeleton, errorFrom } from "@/components/docker/page-frames";
import type { Image } from "@/lib/docker/types";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveLegacyServerId } from "@/lib/servers/legacy-redirect";

export const dynamic = "force-dynamic";

export default async function ImagesPage() {
  await requirePageAuth();
  const serverId = resolveLegacyServerId();
  if (serverId) redirect(`/servers/${serverId}/images`);
  return (
    <Suspense fallback={<TablePageSkeleton description="All images stored on this host" />}>
      <Images />
    </Suspense>
  );
}

async function Images() {
  let images: Image[] | null = null;
  let error: { code: string; message: string } | null = null;

  try {
    images = await getDockerProvider().listImages();
  } catch (e) {
    error = errorFrom(e);
  }

  if (error || !images) {
    return (
      <PageWithError title="Images" description="All images stored on this host" error={error} />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Images"
        description={`${images.length} image${images.length === 1 ? "" : "s"} stored on this host`}
        actions={<RefreshButton />}
      />
      <ImagesView images={images} />
    </div>
  );
}