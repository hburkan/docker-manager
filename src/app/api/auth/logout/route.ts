import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { deleteSession } from "@/lib/auth/sessions";
import { verifySameOrigin } from "@/lib/auth/csrf";
import { recordAuditEvent } from "@/lib/auth/audit";
import { safeLog } from "@/lib/auth/api";
import { sessionCookieOptions } from "@/lib/auth/require";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json(
      { error: { code: "CSRF", message: "Cross-origin request rejected." } },
      { status: 403 }
    );
  }

  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);

  return withAuth(async (session) => {
    const cookieStore = req.cookies.get(config.sessionCookieName)?.value ?? null;
    deleteSession(db, cookieStore);
    recordAuditEvent(db, "LOGOUT", { userId: session.user.id });
    safeLog("Logout");

    const res = NextResponse.json({ data: { ok: true } });
    res.cookies.set(config.sessionCookieName, "", {
      ...sessionCookieOptions(config.sessionTtlMs),
      maxAge: 0,
    });
    return res;
  });
}