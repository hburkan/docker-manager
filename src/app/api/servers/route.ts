import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { requireAdmin } from "@/lib/servers/authorization";
import { createServer, listServerViews } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import { apiErrorFromServer } from "@/lib/servers/api-helpers";

export const dynamic = "force-dynamic";

export async function GET() {
  return withAuth(async () => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    return NextResponse.json({ data: listServerViews(db) });
  });
}

export async function POST(req: NextRequest) {
  if (!requireSameOrigin(req)) {
    return NextResponse.json({ error: { code: "CSRF", message: "Cross-origin request rejected." } }, { status: 403 });
  }
  return withAuth(async (session) => {
    let body: unknown;
    try {
      requireAdmin(session.user);
      const config = getAuthConfig();
      const db = getAppDb(config.databasePath);
      try {
        body = await req.json();
      } catch {
        return NextResponse.json({ error: { code: "SERVER_VALIDATION", message: "Malformed request body." } }, { status: 400 });
      }
      const view = createServer(db, config, body as Parameters<typeof createServer>[2], { actor: session.user });
      return NextResponse.json({ data: view });
    } catch (e) {
      if (e instanceof ServerError) return apiErrorFromServer(e);
      throw e;
    }
  });
}