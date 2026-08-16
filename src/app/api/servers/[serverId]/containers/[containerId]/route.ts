import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { withServerApi } from "@/lib/servers/api-helpers";
import { methodNotAllowed } from "@/lib/api";
import { isValidContainerId } from "@/lib/docker/validate";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ serverId: string; containerId: string }> }) {
  return withAuth(async () => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    const { serverId, containerId } = await params;
    if (!isValidContainerId(containerId)) {
      return NextResponse.json(
        { error: { code: "CONTAINER_NOT_FOUND", message: "Container not found." } },
        { status: 404 }
      );
    }
    return withServerApi(db, config, serverId, async (provider) => {
      const container = await provider.getContainer(containerId);
      if (!container) {
        return NextResponse.json(
          { error: { code: "CONTAINER_NOT_FOUND", message: `The container "${containerId}" no longer exists.` } },
          { status: 404 }
        );
      }
      return container;
    });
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