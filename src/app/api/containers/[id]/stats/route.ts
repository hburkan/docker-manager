import { withAuthProvider, methodNotAllowed, apiError } from "@/lib/api";
import { isValidContainerId } from "@/lib/docker/validate";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/containers/[id]/stats">) {
  const { id } = await ctx.params;
  if (!isValidContainerId(id)) {
    return apiError("BAD_REQUEST", "Invalid container id.", 400);
  }
  return withAuthProvider((provider) => provider.getContainerStats(id));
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