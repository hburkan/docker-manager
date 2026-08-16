import { withAuthProvider, methodNotAllowed } from "@/lib/api";
import { apiError } from "@/lib/api";
import { isValidContainerId } from "@/lib/docker/validate";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: RouteContext<"/api/containers/[id]">) {
  const { id } = await ctx.params;
  if (!isValidContainerId(id)) {
    return apiError("BAD_REQUEST", "Invalid container id.", 400);
  }
  return withAuthProvider(async (provider) => {
    const container = await provider.getContainer(id);
    if (!container) {
      return apiError("CONTAINER_NOT_FOUND", `The container "${id}" no longer exists.`, 404);
    }
    return container;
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