import type { NextRequest } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { withServerApi } from "@/lib/servers/api-helpers";
import { methodNotAllowed, apiError } from "@/lib/api";
import { isValidContainerId } from "@/lib/docker/validate";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest, { params }: { params: Promise<{ serverId: string; containerId: string }> }) {
  return withAuth(async () => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    const { serverId, containerId } = await params;
    if (!isValidContainerId(containerId)) {
      return apiError("BAD_REQUEST", "Invalid container id.", 400);
    }

    const search = req.nextUrl.searchParams;
    const rawLines = Number(search.get("lines") ?? 100);
    const lines = Number.isFinite(rawLines) ? Math.floor(rawLines) : 100;
    const rawStream = search.get("stream");
    const timestamps = search.get("timestamps") !== "false";
    const stream: "all" | "stdout" | "stderr" =
      rawStream === "stdout" || rawStream === "stderr" ? rawStream : "all";

    if (lines < 1 || lines > 5000) {
      return apiError("BAD_REQUEST", "lines must be between 1 and 5000.", 400);
    }

    return withServerApi(db, config, serverId, (provider) =>
      provider.getContainerLogs(containerId, { lines, timestamps, stream })
    );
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