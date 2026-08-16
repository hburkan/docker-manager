import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { getAuthConfig, type AuthConfig } from "./config";
import { hashPassword } from "./password";
import { createUser, findUserByEmail } from "./users";
import { countIdentities } from "./identities";
import { countSessions } from "./sessions";
import { hashToken } from "./tokens";
import type { GoogleVerifiedClaims } from "./google-oauth";
import {
  completeGoogleLogin,
  evaluateGooglePolicy,
  resolveGoogleUser,
} from "./google-login";

let db: Database;

function cfg(env: Record<string, string>): AuthConfig {
  return getAuthConfig(env as unknown as NodeJS.ProcessEnv);
}

const baseClaims: GoogleVerifiedClaims = {
  sub: "google-sub-1",
  email: "alice@example.com",
  email_verified: true,
};

beforeEach(() => {
  db = openDatabase(":memory:");
});

async function seedUser(email: string, disabled = false): Promise<ReturnType<typeof findUserByEmail>> {
  const user = createUser(db, {
    email,
    passwordHash: await hashPassword("a long enough password"),
    role: "viewer",
  });
  if (disabled) {
    db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(user.id);
  }
  return findUserByEmail(db, email);
}

describe("evaluateGooglePolicy", () => {
  it("rejects an unverified email", () => {
    const config = cfg({
      GOOGLE_ALLOWED_EMAILS: "alice@example.com",
      GOOGLE_ALLOWED_DOMAINS: "",
    });
    const result = evaluateGooglePolicy({ ...baseClaims, email_verified: false }, config);
    expect(result).toEqual({ allowed: false, reason: "unverified_email" });
  });

  it("fails safely when no allow-list is configured", () => {
    const config = cfg({ GOOGLE_ALLOWED_EMAILS: "", GOOGLE_ALLOWED_DOMAINS: "" });
    const result = evaluateGooglePolicy(baseClaims, config);
    expect(result).toEqual({ allowed: false, reason: "not_allowed" });
  });

  it("allows an email on the allow-list (case-insensitive)", () => {
    const config = cfg({
      GOOGLE_ALLOWED_EMAILS: "Alice@Example.COM",
      GOOGLE_ALLOWED_DOMAINS: "",
    });
    expect(evaluateGooglePolicy(baseClaims, config)).toEqual({ allowed: true });
  });

  it("allows a domain on the allow-list (case-insensitive)", () => {
    const config = cfg({
      GOOGLE_ALLOWED_EMAILS: "",
      GOOGLE_ALLOWED_DOMAINS: "Example.COM",
    });
    expect(evaluateGooglePolicy(baseClaims, config)).toEqual({ allowed: true });
  });

  it("rejects an email and domain that are not allowed", () => {
    const config = cfg({
      GOOGLE_ALLOWED_EMAILS: "bob@example.com",
      GOOGLE_ALLOWED_DOMAINS: "other.example",
    });
    expect(evaluateGooglePolicy(baseClaims, config)).toEqual({
      allowed: false,
      reason: "not_allowed",
    });
  });
});

describe("resolveGoogleUser", () => {
  it("returns an existing identity-linked user without linking again", async () => {
    const user = await seedUser("alice@example.com");
    db.prepare(
      "INSERT INTO user_identities (id, user_id, provider, provider_subject, provider_email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run("i1", user!.id, "google", "google-sub-1", "alice@example.com", new Date().toISOString(), new Date().toISOString());

    const result = resolveGoogleUser(db, baseClaims);
    expect(result).toEqual({ user: expect.objectContaining({ id: user!.id }), linked: false });
    expect(countIdentities(db)).toBe(1);
  });

  it("links an existing user by email and persists the identity", async () => {
    await seedUser("alice@example.com");
    const result = resolveGoogleUser(db, baseClaims);
    expect(result).toMatchObject({ linked: true });
    if ("rejected" in result) throw new Error("expected a user resolution");
    expect(result.user.email).toBe("alice@example.com");
    expect(countIdentities(db)).toBe(1);
  });

  it("rejects an unknown user without creating an account", async () => {
    const result = resolveGoogleUser(db, baseClaims);
    expect(result).toEqual({ rejected: true, reason: "unknown_user" });
    expect(countIdentities(db)).toBe(0);
  });

  it("rejects a disabled user on the identity path", async () => {
    const user = await seedUser("alice@example.com", true);
    db.prepare(
      "INSERT INTO user_identities (id, user_id, provider, provider_subject, provider_email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run("i1", user!.id, "google", "google-sub-1", "alice@example.com", new Date().toISOString(), new Date().toISOString());

    const result = resolveGoogleUser(db, baseClaims);
    expect(result).toEqual({ rejected: true, reason: "disabled_user" });
  });

  it("rejects a disabled user on the email path", async () => {
    await seedUser("alice@example.com", true);
    const result = resolveGoogleUser(db, baseClaims);
    expect(result).toEqual({ rejected: true, reason: "disabled_user" });
    expect(countIdentities(db)).toBe(0);
  });
});

describe("completeGoogleLogin", () => {
  it("creates a hashed session and records GOOGLE_LOGIN_SUCCESS", async () => {
    const user = await seedUser("alice@example.com");
    const config = cfg({});

    const { token } = completeGoogleLogin(db, config, user!, { linked: false });

    expect(countSessions(db)).toBe(1);
    const row = db.prepare("SELECT token_hash FROM sessions LIMIT 1").get() as {
      token_hash: string;
    };
    expect(row.token_hash).toBe(hashToken(token));
    expect(row.token_hash).not.toBe(token);

    const events = db
      .prepare("SELECT event FROM audit_logs ORDER BY created_at")
      .all() as { event: string }[];
    expect(events.map((e) => e.event)).toContain("GOOGLE_LOGIN_SUCCESS");
  });

  it("records GOOGLE_ACCOUNT_LINKED before GOOGLE_LOGIN_SUCCESS when linking", async () => {
    const user = await seedUser("alice@example.com");
    const config = cfg({});

    completeGoogleLogin(db, config, user!, { linked: true });

    const rows = db
      .prepare("SELECT event, user_id FROM audit_logs ORDER BY created_at, id")
      .all() as { event: string; user_id: string | null }[];
    const linked = rows.find((r) => r.event === "GOOGLE_ACCOUNT_LINKED");
    const success = rows.find((r) => r.event === "GOOGLE_LOGIN_SUCCESS");
    expect(linked).toBeDefined();
    expect(success).toBeDefined();
    expect(linked!.user_id).toBe(user!.id);
    expect(success!.user_id).toBe(user!.id);
    expect(rows.indexOf(linked!)).toBeLessThan(rows.indexOf(success!));
  });
});