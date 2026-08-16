import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { withServerApi } from "@/lib/servers/api-helpers";
import { methodNotAllowed } from "@/lib/api";
import { isValidContainerId } from "@/lib/docker/validate";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ serverId: string; containerId: string }> }) {
  return withAuth(async () => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    const { serverId, containerId } = await params;
    if (!isValidContainerId(containerId)) {
      return new Response(JSON.stringify({ error: { code: "CONTAINER_NOT_FOUND", message: "Container not found." } }), {
        status: 404,
        headers: { "content-type": "application/json" },
      });
    }
    return withServerApi(db, config, serverId, (provider) => provider.getContainerStats(containerId));
  });
}

export async function POST() {
  return methodNotAllowed();
}

export async function PUT() {
  return methodNotAllowed();
}

export async function PATCH() {
  return methodNotAllowed();
}

export async function DELETE() {
  return methodNotAllowed();
}