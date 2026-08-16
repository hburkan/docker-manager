import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { requireAdmin } from "@/lib/servers/authorization";
import { getServerView, updateServer, deleteServer } from "@/lib/servers/service";
import { ServerError, serverNotFoundError } from "@/lib/servers/errors";
import { apiErrorFromServer } from "@/lib/servers/api-helpers";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withAuth(async () => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    const { id } = await params;
    const view = getServerView(db, id);
    if (!view) throw serverNotFoundError();
    return NextResponse.json({ data: view });
  }).then(
    (res) => res,
    (e) => (e instanceof ServerError ? apiErrorFromServer(e) : Promise.reject(e))
  );
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(req)) {
    return NextResponse.json({ error: { code: "CSRF", message: "Cross-origin request rejected." } }, { status: 403 });
  }
  return withAuth(async (session) => {
    let body: unknown;
    try {
      requireAdmin(session.user);
      const config = getAuthConfig();
      const db = getAppDb(config.databasePath);
      const { id } = await params;
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: { code: "SERVER_VALIDATION", message: "Malformed request body." } }, { status: 400 });
      }
      const view = updateServer(db, config, id, body as Parameters<typeof updateServer>[3], { actor: session.user });
      return NextResponse.json({ data: view });
    } catch (e) {
      if (e instanceof ServerError) return apiErrorFromServer(e);
      throw e;
    }
  });
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(req)) {
    return NextResponse.json({ error: { code: "CSRF", message: "Cross-origin request rejected." } }, { status: 403 });
  }
  return withAuth(async (session) => {
    try {
      requireAdmin(session.user);
      const config = getAuthConfig();
      const db = getAppDb(config.databasePath);
      const { id } = await params;
      deleteServer(db, id, { actor: session.user });
      return NextResponse.json({ data: { ok: true } });
    } catch (e) {
      if (e instanceof ServerError) return apiErrorFromServer(e);
      throw e;
    }
  });
}