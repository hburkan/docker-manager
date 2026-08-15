import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { sessionCookieOptions } from "@/lib/auth/require";
import { recordAuditEvent } from "@/lib/auth/audit";
import {
  clearGoogleOauthCookieOptions,
  GoogleAuthError,
  googleAuthEnabled,
  GOOGLE_OAUTH_COOKIE,
  verifyGoogleCallback,
} from "@/lib/auth/google-oauth";
import {
  completeGoogleLogin,
  evaluateGooglePolicy,
  resolveGoogleUser,
} from "@/lib/auth/google-login";

export const dynamic = "force-dynamic";

function clientIp(req: NextRequest): string | undefined {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? undefined;
}

function loginErrorRedirect(req: NextRequest): NextResponse {
  const res = NextResponse.redirect(new URL("/login?google=error", req.url), 302);
  res.cookies.set(GOOGLE_OAUTH_COOKIE, "", clearGoogleOauthCookieOptions());
  return res;
}

export async function GET(req: NextRequest) {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);

  if (!googleAuthEnabled(config)) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Not found." } },
      { status: 404 }
    );
  }

  const raw = req.cookies.get(GOOGLE_OAUTH_COOKIE)?.value ?? null;

  let state: string;
  let nonce: string;
  try {
    if (!raw) throw new Error("missing state cookie");
    const parsed = JSON.parse(raw) as { state?: unknown; nonce?: unknown };
    if (typeof parsed.state !== "string" || typeof parsed.nonce !== "string") {
      throw new Error("malformed state cookie");
    }
    state = parsed.state;
    nonce = parsed.nonce;
  } catch {
    recordAuditEvent(db, "GOOGLE_LOGIN_FAILURE", { metadata: { reason: "invalid_state" } });
    return loginErrorRedirect(req);
  }

  let claims;
  try {
    claims = await verifyGoogleCallback(config, req.url, state, nonce);
  } catch (e) {
    const reason = e instanceof GoogleAuthError ? e.reason : "invalid_callback";
    recordAuditEvent(db, "GOOGLE_LOGIN_FAILURE", { metadata: { reason } });
    return loginErrorRedirect(req);
  }

  const policy = evaluateGooglePolicy(claims, config);
  if (!policy.allowed) {
    recordAuditEvent(db, "GOOGLE_LOGIN_REJECTED", { metadata: { reason: policy.reason } });
    return loginErrorRedirect(req);
  }

  const resolution = resolveGoogleUser(db, claims);
  if ("rejected" in resolution) {
    recordAuditEvent(db, "GOOGLE_LOGIN_REJECTED", { metadata: { reason: resolution.reason } });
    return loginErrorRedirect(req);
  }

  const { token } = completeGoogleLogin(db, config, resolution.user, {
    linked: resolution.linked,
    ip: clientIp(req),
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  const res = NextResponse.redirect(new URL("/", req.url), 302);
  res.cookies.set(GOOGLE_OAUTH_COOKIE, "", clearGoogleOauthCookieOptions());
  res.cookies.set(config.sessionCookieName, token, sessionCookieOptions(config.sessionTtlMs));
  return res;
}