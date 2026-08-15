import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { ensureAdminUser } from "@/lib/auth/bootstrap";
import { getAuthConfig } from "@/lib/auth/config";
import { createUser, findUserByEmail } from "@/lib/auth/users";
import { createSession, countSessions } from "@/lib/auth/sessions";
import { hashToken } from "@/lib/auth/tokens";
import { verifyPassword, hashPassword } from "@/lib/auth/password";

vi.hoisted(() => {
  process.env.DOCKER_MANAGER_ADMIN_EMAIL = "admin@example.com";
  process.env.DOCKER_MANAGER_ADMIN_PASSWORD = "correct horse battery staple";
  process.env.LOGIN_MAX_ATTEMPTS = "3";
  process.env.LOGIN_RATE_WINDOW_MS = "60000";
  process.env.LOGIN_LOCKOUT_MS = "60000";
});

const { state } = vi.hoisted(() => ({
  state: {
    cookie: null as string | null,
    db: null as unknown as Database,
  },
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return { ...actual, getAppDb: () => state.db };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.cookie ? { name, value: state.cookie } : undefined,
  }),
}));

import { POST as loginPost } from "./login/route";
import { GET as sessionGet } from "./session/route";
import { POST as logoutPost } from "./logout/route";
import { POST as changePasswordPost } from "./change-password/route";

const config = getAuthConfig();
const EMAIL = "admin@example.com";
const PASSWORD = "correct horse battery staple";

function freshDb(): Database {
  const db = openDatabase(":memory:");
  state.db = db;
  return db;
}

function jsonRequest(
  url: string,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): NextRequest {
  return new NextRequest(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
}

function authHeaders(ip: string, origin = "http://localhost"): Record<string, string> {
  return { "x-forwarded-for": ip, origin, host: "localhost" };
}

async function seedUser(email: string, password = PASSWORD) {
  const existing = findUserByEmail(state.db, email);
  if (existing) return existing;
  return createUser(state.db, {
    email,
    passwordHash: await hashPassword(password),
    role: "admin",
  });
}

beforeEach(() => {
  freshDb();
  state.cookie = null;
});

describe("POST /api/auth/login", () => {
  it("authenticates valid credentials and issues an HttpOnly session cookie", async () => {
    await ensureAdminUser(state.db, config);

    const res = await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: EMAIL, password: PASSWORD }, authHeaders("1.1.1.1"))
    );
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.data.authenticated).toBe(true);
    expect(body.data.user.email).toBe(EMAIL);
    expect(body.data.user.role).toBe("admin");
    expect(body.data.user).not.toHaveProperty("password");
    expect(body.data.user).not.toHaveProperty("password_hash");
    expect(JSON.stringify(body)).not.toContain(PASSWORD);

    const cookie = res.cookies.get("dm_session");
    expect(cookie).toBeDefined();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe("strict");
    expect(cookie!.path).toBe("/");
    expect(cookie!.value.length).toBeGreaterThanOrEqual(32);
  });

  it("stores only a hashed token, never the plaintext session token", async () => {
    await ensureAdminUser(state.db, config);
    const res = await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: EMAIL, password: PASSWORD }, authHeaders("1.1.1.2"))
    );
    const cookie = res.cookies.get("dm_session")!.value;
    expect(countSessions(state.db)).toBe(1);

    const row = state.db
      .prepare("SELECT token_hash FROM sessions LIMIT 1")
      .get() as { token_hash: string };
    expect(row.token_hash).toBe(hashToken(cookie));
    expect(row.token_hash).not.toBe(cookie);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects an invalid password with a generic message", async () => {
    await seedUser("alice@example.com");
    const res = await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: "alice@example.com", password: "wrong-password" }, authHeaders("1.1.1.3"))
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.message).toBe("Invalid email or password.");
    expect(res.cookies.get("dm_session")).toBeUndefined();
  });

  it("does not reveal whether an email exists", async () => {
    await seedUser("alice@example.com");
    const res = await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: "ghost@example.com", password: PASSWORD }, authHeaders("1.1.1.4"))
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.message).toBe("Invalid email or password.");
  });

  it("rejects a malformed request body", async () => {
    await ensureAdminUser(state.db, config);
    const res = await loginPost(
      new NextRequest("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "1.1.1.5" },
        body: "{not json",
      })
    );
    expect(res.status).toBe(400);
  });

  it("rate limits after repeated failed attempts and includes Retry-After", async () => {
    await seedUser("ratelimit@example.com");
    const ip = "10.0.0.9";
    for (let i = 0; i < 3; i++) {
      const res = await loginPost(
        jsonRequest("http://localhost/api/auth/login", { email: "ratelimit@example.com", password: "wrong-password" }, authHeaders(ip))
      );
      expect(res.status).toBe(401);
    }

    const res = await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: "ratelimit@example.com", password: PASSWORD }, authHeaders(ip))
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeDefined();
    const body = await res.json();
    expect(body.error.code).toBe("RATE_LIMITED");
  });

  it("records login audit events", async () => {
    await seedUser("audit@example.com");
    await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: "audit@example.com", password: "wrong-password" }, authHeaders("1.1.1.7"))
    );
    await loginPost(
      jsonRequest("http://localhost/api/auth/login", { email: "audit@example.com", password: PASSWORD }, authHeaders("1.1.1.8"))
    );
    const row = state.db.prepare("SELECT event FROM audit_logs ORDER BY created_at").all() as {
      event: string;
    }[];
    const events = row.map((r) => r.event);
    expect(events).toContain("LOGIN_FAILURE");
    expect(events).toContain("LOGIN_SUCCESS");
  });
});

describe("GET /api/auth/session", () => {
  it("reports unauthenticated when no cookie is present", async () => {
    const res = await sessionGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.authenticated).toBe(false);
  });

  it("reports the user for a valid session without leaking secrets", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await sessionGet();
    const body = await res.json();
    expect(body.data.authenticated).toBe(true);
    expect(body.data.user.email).toBe(EMAIL);
    expect(body.data.user.role).toBe("admin");
    expect(JSON.stringify(body)).not.toContain("password");
    expect(JSON.stringify(body)).not.toContain("token");
  });

  it("treats an unknown token as unauthenticated", async () => {
    state.cookie = "bogus-token";
    const res = await sessionGet();
    const body = await res.json();
    expect(body.data.authenticated).toBe(false);
  });

  it("treats an expired session as unauthenticated", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.db
      .prepare("UPDATE sessions SET expires_at = ?")
      .run(new Date(Date.now() - 60_000).toISOString());
    state.cookie = token;

    const res = await sessionGet();
    const body = await res.json();
    expect(body.data.authenticated).toBe(false);
    expect(countSessions(state.db)).toBe(0);
  });
});

describe("POST /api/auth/logout", () => {
  it("rejects a cross-origin request", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await logoutPost(
      new NextRequest("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { origin: "https://evil.example" },
      })
    );
    expect(res.status).toBe(403);
  });

  it("signs out a valid session and clears the cookie", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await logoutPost(
      new NextRequest("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { origin: "http://localhost", host: "localhost", cookie: `dm_session=${token}` },
      })
    );
    expect(res.status).toBe(200);
    const cookie = res.cookies.get("dm_session");
    expect(cookie).toBeDefined();
    expect(cookie!.maxAge).toBe(0);
    expect(countSessions(state.db)).toBe(0);

    const row = state.db.prepare("SELECT event FROM audit_logs WHERE event = 'LOGOUT'").get();
    expect(row).toBeDefined();
  });

  it("rejects unauthenticated requests", async () => {
    const res = await logoutPost(
      new NextRequest("http://localhost/api/auth/logout", {
        method: "POST",
        headers: { origin: "http://localhost", host: "localhost" },
      })
    );
    expect(res.status).toBe(401);
  });
});

describe("POST /api/auth/change-password", () => {
  function authedRequest(body: unknown, ip = "2.2.2.2"): NextRequest {
    return jsonRequest("http://localhost/api/auth/change-password", body, authHeaders(ip));
  }

  it("requires a session", async () => {
    const res = await changePasswordPost(
      new NextRequest("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ currentPassword: "x", newPassword: "y", confirmPassword: "y" }),
      })
    );
    expect(res.status).toBe(401);
  });

  it("rejects an incorrect current password", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await changePasswordPost(
      authedRequest({ currentPassword: "nope", newPassword: "a brand new passphrase", confirmPassword: "a brand new passphrase" })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.message).toBe("Current password is incorrect.");
  });

  it("rejects mismatched confirmation", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await changePasswordPost(
      authedRequest({ currentPassword: PASSWORD, newPassword: "a brand new passphrase", confirmPassword: "different" })
    );
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error.message).toBe("Passwords do not match.");
  });

  it("rejects a weak new password", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await changePasswordPost(
      authedRequest({ currentPassword: PASSWORD, newPassword: "short", confirmPassword: "short" })
    );
    expect(res.status).toBe(400);
  });

  it("changes the password, invalidates other sessions, and issues a fresh one", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token: oldToken } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = oldToken;
    expect(countSessions(state.db)).toBe(2);

    const newPassword = "a completely new passphrase";
    const res = await changePasswordPost(
      authedRequest({ currentPassword: PASSWORD, newPassword, confirmPassword: newPassword })
    );
    expect(res.status).toBe(200);

    expect(countSessions(state.db)).toBe(1);
    const cookie = res.cookies.get("dm_session");
    expect(cookie).toBeDefined();
    expect(cookie!.value).not.toBe(oldToken);

    const stored = findUserByEmail(state.db, EMAIL)!;
    expect(await verifyPassword(stored.password_hash, newPassword)).toBe(true);
    expect(await verifyPassword(stored.password_hash, PASSWORD)).toBe(false);

    const row = state.db.prepare("SELECT event FROM audit_logs WHERE event = 'PASSWORD_CHANGED'").get();
    expect(row).toBeDefined();
  });

  it("rejects a cross-origin request", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const res = await changePasswordPost(
      new NextRequest("http://localhost/api/auth/change-password", {
        method: "POST",
        headers: { "content-type": "application/json", origin: "https://evil.example" },
        body: JSON.stringify({ currentPassword: PASSWORD, newPassword: "a brand new passphrase", confirmPassword: "a brand new passphrase" }),
      })
    );
    expect(res.status).toBe(403);
  });
});

describe("protected API endpoints", () => {
  it("returns a 401 JSON response without a session (no redirect)", async () => {
    const { withAuthProvider } = await import("@/lib/api");
    const res = await withAuthProvider(() => Promise.resolve({ ok: true }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error.code).toBe("UNAUTHORIZED");
    expect(body.error.message).toBe("Authentication required.");
  });

  it("delegates to the provider when authenticated", async () => {
    await ensureAdminUser(state.db, config);
    const admin = findUserByEmail(state.db, EMAIL)!;
    const { token } = createSession(state.db, admin.id, { ttlMs: config.sessionTtlMs });
    state.cookie = token;

    const { withAuthProvider } = await import("@/lib/api");
    const res = await withAuthProvider(async () => ({ answer: 42 }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.answer).toBe(42);
  });
});