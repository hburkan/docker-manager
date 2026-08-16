import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { ensureAdminUser, AdminBootstrapError } from "@/lib/auth/bootstrap";
import { findUserByEmail, updateLastLogin } from "@/lib/auth/users";
import { verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/sessions";
import { ipHash } from "@/lib/auth/sessions";
import { LoginRateLimiter } from "@/lib/auth/rate-limit";
import { sessionCookieOptions } from "@/lib/auth/require";
import { recordAuditEvent } from "@/lib/auth/audit";
import { safeLog } from "@/lib/auth/api";
import { ensureDefaultServer } from "@/lib/servers/bootstrap";

export const dynamic = "force-dynamic";

const config = getAuthConfig();

const limiter = new LoginRateLimiter({
  maxAttempts: config.loginMaxAttempts,
  windowMs: config.loginWindowMs,
  lockoutMs: config.loginLockoutMs,
});

function clientIp(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}

function rateLimited(retryAfterMs: number): NextResponse {
  return NextResponse.json(
    { error: { code: "RATE_LIMITED", message: "Too many attempts. Try again later." } },
    { status: 429, headers: { "Retry-After": String(Math.ceil(retryAfterMs / 1000)) } }
  );
}

function invalidCredentials(): NextResponse {
  return NextResponse.json(
    { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password." } },
    { status: 401 }
  );
}

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: { code: "BAD_REQUEST", message: "Malformed request body." } },
      { status: 400 }
    );
  }

  const email = typeof (body as { email?: unknown })?.email === "string" ? (body as { email: string }).email : "";
  const password = typeof (body as { password?: unknown })?.password === "string" ? (body as { password: string }).password : "";

  if (!email || !password) {
    return invalidCredentials();
  }

  const ip = clientIp(req);
  const ipKey = `ip:${ipHash(ip) ?? "unknown"}`;
  const emailKey = `email:${email.trim().toLowerCase()}`;

  for (const key of [ipKey, emailKey]) {
    const result = limiter.check(key);
    if (!result.allowed) {
      safeLog("Login failed (rate limited)");
      return rateLimited(result.retryAfterMs ?? config.loginLockoutMs);
    }
  }

  const db = getAppDb(config.databasePath);

  try {
    await ensureAdminUser(db, config);
    ensureDefaultServer(db);
  } catch (e) {
    if (e instanceof AdminBootstrapError) {
      console.error("[auth] " + e.message);
      safeLog("Login failed (no admin configured)");
      recordAuditEvent(db, "LOGIN_FAILURE", { metadata: { reason: "no_admin" } });
      return invalidCredentials();
    }
    throw e;
  }

  const user = findUserByEmail(db, email);
  if (!user || user.disabled) {
    limiter.recordFailure(ipKey);
    limiter.recordFailure(emailKey);
    recordAuditEvent(db, "LOGIN_FAILURE", { metadata: { reason: "unknown_user" } });
    safeLog("Login failed");
    return invalidCredentials();
  }

  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) {
    limiter.recordFailure(ipKey);
    limiter.recordFailure(emailKey);
    recordAuditEvent(db, "LOGIN_FAILURE", { metadata: { reason: "bad_password" } });
    safeLog("Login failed");
    return invalidCredentials();
  }

  limiter.reset(ipKey);
  limiter.reset(emailKey);
  updateLastLogin(db, user.id, new Date());
  const { token } = createSession(db, user.id, {
    ip,
    userAgent: req.headers.get("user-agent") ?? undefined,
    ttlMs: config.sessionTtlMs,
  });
  recordAuditEvent(db, "LOGIN_SUCCESS", { userId: user.id });

  const res = NextResponse.json({
    data: {
      authenticated: true,
      user: { id: user.id, email: user.email, role: user.role },
    },
  });
  res.cookies.set(config.sessionCookieName, token, sessionCookieOptions(config.sessionTtlMs));
  safeLog("Login succeeded");
  return res;
}