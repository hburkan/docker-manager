import { NextRequest, NextResponse } from "next/server";
import { withAuth } from "@/lib/auth/api";
import { requireSameOrigin } from "@/lib/auth/csrf";
import { requireAdmin } from "@/lib/servers/authorization";
import { testConnectionConfig, type ConnectionTestResult } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import { apiErrorFromServer } from "@/lib/servers/api-helpers";
import type { ServerCreateInput } from "@/lib/servers/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!requireSameOrigin(req)) {
    return NextResponse.json(
      { error: { code: "CSRF", message: "Cross-origin request rejected." } },
      { status: 403 }
    );
  }

  // Unauthenticated requests should be handled by withAuth before admin check
  return withAuth(async (session) => {
    try {
      requireAdmin(session.user);

      const body = await req.json();
      
      // Explicitly pick only allowed fields to prevent injection
      const input: ServerCreateInput = {
        name: String(body.name || ""),
        description: body.description ? String(body.description) : undefined,
        connectionType: body.connectionType,
        socketPath: body.socketPath ? String(body.socketPath) : undefined,
        host: body.host ? String(body.host) : undefined,
        port: body.port !== undefined ? Number(body.port) : undefined,
        tlsVerify: body.tlsVerify !== false,
        credentials: body.credentials,
      };

      const result: ConnectionTestResult = await testConnectionConfig(input);
      return NextResponse.json({ data: result });
    } catch (e) {
      if (e instanceof ServerError) return apiErrorFromServer(e);
      // Let it crash (500) if it's an unexpected error, sanitized by Next.js in production
      throw e;
    }
  });
}
