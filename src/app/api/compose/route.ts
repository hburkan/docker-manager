import { withProvider, methodNotAllowed } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET() {
  return withProvider(async (provider) => ({
    projects: await provider.getComposeProjects(),
    standalone: await provider.getStandaloneContainers(),
  }));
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