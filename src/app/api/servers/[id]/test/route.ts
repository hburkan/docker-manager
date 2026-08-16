import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { requireAdmin } from "@/lib/servers/authorization";
import { testConnection, type ConnectionTestResult } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import { apiErrorFromServer } from "@/lib/servers/api-helpers";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!requireSameOrigin(req)) {
    return NextResponse.json({ error: { code: "CSRF", message: "Cross-origin request rejected." } }, { status: 403 });
  }
  return withAuth(async (session) => {
    try {
      requireAdmin(session.user);
      const config = getAuthConfig();
      const db = getAppDb(config.databasePath);
      const { id } = await params;
      const result: ConnectionTestResult = await testConnection(db, config, id, {
        actor: session.user,
        ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? undefined,
      });
      return NextResponse.json({ data: result });
    } catch (e) {
      if (e instanceof ServerError) return apiErrorFromServer(e);
      throw e;
    }
  });
}