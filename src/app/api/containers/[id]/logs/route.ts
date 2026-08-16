import type { NextRequest } from "next/server";
import { withAuthProvider, methodNotAllowed, apiError } from "@/lib/api";
import { isValidContainerId } from "@/lib/docker/validate";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  ctx: RouteContext<"/api/containers/[id]/logs">
) {
  const { id } = await ctx.params;
  if (!isValidContainerId(id)) {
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

  return withAuthProvider((provider) => provider.getContainerLogs(id, { lines, timestamps, stream }));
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