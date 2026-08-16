import type { Database } from "better-sqlite3";
import type { AuthConfig } from "./config";
import type { GoogleVerifiedClaims } from "./google-oauth";
import { findUserByEmail, findUserById, updateLastLogin, type UserRow } from "./users";
import { findIdentity, linkIdentity } from "./identities";
import { createSession } from "./sessions";
import { recordAuditEvent } from "./audit";

export type GoogleRejectReason =
  | "unverified_email"
  | "not_allowed"
  | "unknown_user"
  | "disabled_user";

export type GooglePolicyResult =
  | { allowed: true }
  | { allowed: false; reason: GoogleRejectReason };

export function evaluateGooglePolicy(
  claims: GoogleVerifiedClaims,
  config: AuthConfig
): GooglePolicyResult {
  if (!claims.email_verified) return { allowed: false, reason: "unverified_email" };
  if (config.googleAllowedEmails.length === 0 && config.googleAllowedDomains.length === 0) {
    return { allowed: false, reason: "not_allowed" };
  }
  const email = claims.email.trim().toLowerCase();
  if (config.googleAllowedEmails.includes(email)) return { allowed: true };
  const at = email.lastIndexOf("@");
  if (at > 0 && config.googleAllowedDomains.includes(email.slice(at + 1))) return { allowed: true };
  return { allowed: false, reason: "not_allowed" };
}

export type GoogleUserResolution =
  | { user: UserRow; linked: boolean }
  | { rejected: true; reason: GoogleRejectReason };

export function resolveGoogleUser(
  db: Database,
  claims: GoogleVerifiedClaims
): GoogleUserResolution {
  const identity = findIdentity(db, "google", claims.sub);
  if (identity) {
    const user = findUserById(db, identity.user_id);
    if (!user || user.disabled) return { rejected: true, reason: "disabled_user" };
    return { user, linked: false };
  }
  const user = findUserByEmail(db, claims.email);
  if (!user) return { rejected: true, reason: "unknown_user" };
  if (user.disabled) return { rejected: true, reason: "disabled_user" };
  linkIdentity(db, user.id, "google", claims.sub, claims.email);
  return { user, linked: true };
}

export function completeGoogleLogin(
  db: Database,
  config: AuthConfig,
  user: UserRow,
  opts: { linked: boolean; ip?: string; userAgent?: string }
): { token: string } {
  updateLastLogin(db, user.id, new Date());
  const { token } = createSession(db, user.id, {
    ip: opts.ip,
    userAgent: opts.userAgent,
    ttlMs: config.sessionTtlMs,
  });
  if (opts.linked) {
    recordAuditEvent(db, "GOOGLE_ACCOUNT_LINKED", {
      userId: user.id,
      metadata: { provider: "google" },
    });
  }
  recordAuditEvent(db, "GOOGLE_LOGIN_SUCCESS", { userId: user.id });
  return { token };
}