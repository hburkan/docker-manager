import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { verifySameOrigin } from "@/lib/auth/csrf";
import { verifyPassword, hashPassword, isStrongPassword } from "@/lib/auth/password";
import { setPasswordHash } from "@/lib/auth/users";
import { createSession, deleteUserSessions } from "@/lib/auth/sessions";
import { recordAuditEvent } from "@/lib/auth/audit";
import { safeLog } from "@/lib/auth/api";
import { sessionCookieOptions } from "@/lib/auth/require";

export const dynamic = "force-dynamic";

function badRequest(message: string): NextResponse {
  return NextResponse.json(
    { error: { code: "BAD_REQUEST", message } },
    { status: 400 }
  );
}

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
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return badRequest("Malformed request body.");
    }

    const currentPassword =
      typeof (body as { currentPassword?: unknown })?.currentPassword === "string"
        ? (body as { currentPassword: string }).currentPassword
        : "";
    const newPassword =
      typeof (body as { newPassword?: unknown })?.newPassword === "string"
        ? (body as { newPassword: string }).newPassword
        : "";
    const confirmPassword =
      typeof (body as { confirmPassword?: unknown })?.confirmPassword === "string"
        ? (body as { confirmPassword: string }).confirmPassword
        : "";

    if (newPassword !== confirmPassword) {
      return badRequest("Passwords do not match.");
    }

    const policy = isStrongPassword(newPassword);
    if (!policy.ok) {
      return badRequest(policy.reason ?? "Password does not meet the requirements.");
    }

    const user = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(session.user.id) as
      | { password_hash: string }
      | undefined;
    if (!user) {
      return badRequest("Account not found.");
    }

    const currentOk = await verifyPassword(user.password_hash, currentPassword);
    if (!currentOk) {
      return badRequest("Current password is incorrect.");
    }

    const newHash = await hashPassword(newPassword);
    setPasswordHash(db, session.user.id, newHash);
    deleteUserSessions(db, session.user.id);

    const { token } = createSession(db, session.user.id, {
      ttlMs: config.sessionTtlMs,
    });
    recordAuditEvent(db, "PASSWORD_CHANGED", { userId: session.user.id });
    safeLog("Password changed");

    const res = NextResponse.json({ data: { ok: true } });
    res.cookies.set(config.sessionCookieName, token, sessionCookieOptions(config.sessionTtlMs));
    return res;
  });
}