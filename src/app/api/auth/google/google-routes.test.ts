import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { ensureAdminUser } from "@/lib/auth/bootstrap";
import { getAuthConfig } from "@/lib/auth/config";
import { createUser, findUserByEmail } from "@/lib/auth/users";
import { countSessions } from "@/lib/auth/sessions";
import { countIdentities } from "@/lib/auth/identities";
import { hashPassword } from "@/lib/auth/password";

vi.hoisted(() => {
  process.env.DOCKER_MANAGER_ADMIN_EMAIL = "admin@example.com";
  process.env.DOCKER_MANAGER_ADMIN_PASSWORD = "correct horse battery staple";
  process.env.LOGIN_MAX_ATTEMPTS = "10";
  process.env.LOGIN_RATE_WINDOW_MS = "60000";
  process.env.LOGIN_LOCKOUT_MS = "60000";
  process.env.GOOGLE_AUTH_ENABLED = "true";
  process.env.GOOGLE_CLIENT_ID = "test-client";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  process.env.GOOGLE_REDIRECT_URI = "http://localhost/api/auth/google/callback";
  process.env.GOOGLE_ALLOWED_EMAILS = "alice@example.com";
  process.env.GOOGLE_ALLOWED_DOMAINS = "";
});

const { state, oauthMock } = vi.hoisted(() => ({
  state: {
    cookie: null as string | null,
    db: null as unknown as Database,
  },
  oauthMock: {
    claims: null as Record<string, unknown> | null,
    failCallback: false,
  },
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return { ...actual, getAppDb: () => state.db };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (state.cookie ? { name, value: state.cookie } : undefined),
  }),
}));

vi.mock("openid-client", () => {
  let n = 0;
  return {
    discovery: async () => ({ marker: "config" }),
    buildAuthorizationUrl: (_config: unknown, parameters: Record<string, string>) =>
      new URL(
        "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams(parameters).toString()
      ),
    authorizationCodeGrant: async () => {
      if (oauthMock.failCallback) throw new Error("id token rejected");
      return { claims: () => oauthMock.claims };
    },
    randomState: () => String(++n).padStart(32, "0"),
    randomNonce: () => String(++n).padStart(32, "0"),
  };
});

import { GET as googleStartGet } from "./start/route";
import { GET as googleCallbackGet } from "./callback/route";
import { POST as loginPost } from "../login/route";
import { GET as sessionGet } from "../session/route";

const config = getAuthConfig();
const EMAIL = "admin@example.com";
const PASSWORD = "correct horse battery staple";

const validClaims = { sub: "google-sub-1", email: "alice@example.com", email_verified: true };

function freshDb(): Database {
  const db = openDatabase(":memory:");
  state.db = db;
  return db;
}

async function seedUser(email: string, disabled = false) {
  const existing = findUserByEmail(state.db, email);
  const user =
    existing ?? createUser(state.db, { email, passwordHash: await hashPassword(PASSWORD), role: "viewer" });
  if (disabled) state.db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(user.id);
  return user;
}

function startRequest(): NextRequest {
  return new NextRequest("http://localhost/api/auth/google/start");
}

function callbackRequest(
  stateValue: string | null,
  query: Record<string, string> = {},
  ip = "1.1.1.1"
): NextRequest {
  const url = new URL("http://localhost/api/auth/google/callback");
  for (const [key, value] of Object.entries(query)) url.searchParams.set(key, value);
  const headers: Record<string, string> = {
    "x-forwarded-for": ip,
    host: "localhost",
  };
  if (stateValue !== null) headers.cookie = `google_oauth_state=${encodeURIComponent(stateValue)}`;
  return new NextRequest(url.toString(), { headers });
}

async function runGoogleCallback(
  stateValue: string | null,
  query: Record<string, string> = {}
) {
  return googleCallbackGet(callbackRequest(stateValue, query));
}

async function startAndGetStateCookie() {
  const res = await googleStartGet(startRequest());
  const cookie = res.cookies.get("google_oauth_state");
  expect(cookie).toBeDefined();
  return { res, cookie: cookie! };
}

beforeEach(async () => {
  freshDb();
  state.cookie = null;
  oauthMock.claims = { ...validClaims };
  oauthMock.failCallback = false;
  process.env.GOOGLE_AUTH_ENABLED = "true";
  process.env.GOOGLE_ALLOWED_EMAILS = "alice@example.com";
  process.env.GOOGLE_ALLOWED_DOMAINS = "";
});

describe("GET /api/auth/google/start", () => {
  it("returns 404 when Google sign-in is disabled", async () => {
    process.env.GOOGLE_AUTH_ENABLED = "false";
    const res = await googleStartGet(startRequest());
    expect(res.status).toBe(404);
    expect(res.cookies.get("google_oauth_state")).toBeUndefined();
  });

  it("redirects to Google and sets a short-lived HttpOnly state cookie", async () => {
    const res = await googleStartGet(startRequest());
    expect(res.status).toBe(302);
    const location = new URL(res.headers.get("location")!);
    expect(location.hostname).toContain("google");

    const cookie = res.cookies.get("google_oauth_state");
    expect(cookie).toBeDefined();
    expect(cookie!.httpOnly).toBe(true);
    expect(cookie!.sameSite).toBe("lax");
    expect(cookie!.path).toBe("/api/auth/google");
    expect(cookie!.maxAge).toBe(600);
    const parsed = JSON.parse(cookie!.value) as { state: string; nonce: string };
    expect(parsed.state).toHaveLength(32);
    expect(parsed.nonce).toHaveLength(32);
  });
});

describe("GET /api/auth/google/callback", () => {
  it("returns 404 when Google sign-in is disabled", async () => {
    process.env.GOOGLE_AUTH_ENABLED = "false";
    const res = await runGoogleCallback("{}");
    expect(res.status).toBe(404);
  });

  it("rejects a callback with no state cookie", async () => {
    const res = await runGoogleCallback(null);
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    expect(new URL(res.headers.get("location")!).searchParams.get("google")).toBe("error");
    const row = state.db
      .prepare("SELECT event, metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_FAILURE'")
      .get() as { event: string; metadata: string };
    expect(row).toBeDefined();
    expect(JSON.parse(row.metadata).reason).toBe("invalid_state");
  });

  it("rejects a callback whose state does not match the cookie", async () => {
    const { cookie } = await startAndGetStateCookie();
    const res = await runGoogleCallback(cookie.value, { code: "c", state: "totally-wrong-state" });
    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
    const row = state.db
      .prepare("SELECT metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_FAILURE'")
      .get() as { metadata: string };
    expect(JSON.parse(row.metadata).reason).toBe("invalid_state");
  });

  it("rejects a callback when the OIDC client rejects the ID token", async () => {
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    oauthMock.failCallback = true;
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    expect(res.status).toBe(302);
    const row = state.db
      .prepare("SELECT metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_FAILURE'")
      .get() as { metadata: string };
    expect(JSON.parse(row.metadata).reason).toBe("invalid_callback");
  });

  it("rejects an unverified email", async () => {
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    oauthMock.claims = { ...validClaims, email_verified: false };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    const row = state.db
      .prepare("SELECT metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_REJECTED'")
      .get() as { metadata: string };
    expect(JSON.parse(row.metadata).reason).toBe("unverified_email");
    expect(res.status).toBe(302);
  });

  it("rejects an email not on the allow-list", async () => {
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    oauthMock.claims = { sub: "sub-x", email: "mallory@evil.example", email_verified: true };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    const row = state.db
      .prepare("SELECT metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_REJECTED'")
      .get() as { metadata: string };
    expect(JSON.parse(row.metadata).reason).toBe("not_allowed");
    expect(res.status).toBe(302);
  });

  it("rejects an allowed email with no matching account without creating one", async () => {
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    oauthMock.claims = { ...validClaims, sub: "sub-ghost", email: "alice@example.com" };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    const row = state.db
      .prepare("SELECT metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_REJECTED'")
      .get() as { metadata: string };
    expect(JSON.parse(row.metadata).reason).toBe("unknown_user");
    expect(res.status).toBe(302);
    expect(findUserByEmail(state.db, "alice@example.com")).toBeNull();
  });

  it("signs in an existing user and links the Google identity", async () => {
    await seedUser("alice@example.com");
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    const res = await runGoogleCallback(cookie.value, { code: "authcode", state: parsed.state });

    expect(res.status).toBe(302);
    expect(new URL(res.headers.get("location")!).pathname).toBe("/");

    const sessionCookie = res.cookies.get("dm_session");
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie!.httpOnly).toBe(true);
    expect(sessionCookie!.sameSite).toBe("strict");
    expect(sessionCookie!.value.length).toBeGreaterThanOrEqual(32);

    expect(countSessions(state.db)).toBe(1);
    expect(countIdentities(state.db)).toBe(1);
    const identity = state.db
      .prepare("SELECT provider, provider_subject, provider_email FROM user_identities")
      .get() as { provider: string; provider_subject: string; provider_email: string };
    expect(identity.provider).toBe("google");
    expect(identity.provider_subject).toBe("google-sub-1");
    expect(identity.provider_email).toBe("alice@example.com");

    const events = state.db
      .prepare("SELECT event FROM audit_logs ORDER BY created_at, id")
      .all() as { event: string }[];
    const names = events.map((e) => e.event);
    expect(names).toContain("GOOGLE_ACCOUNT_LINKED");
    expect(names).toContain("GOOGLE_LOGIN_SUCCESS");
  });

  it("signs in an already-linked identity without creating a second row", async () => {
    const user = await seedUser("alice@example.com");
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };

    await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });

    expect(countSessions(state.db)).toBe(2);
    expect(countIdentities(state.db)).toBe(1);
    const linked = state.db
      .prepare("SELECT event FROM audit_logs WHERE event = 'GOOGLE_ACCOUNT_LINKED'")
      .all();
    expect(linked).toHaveLength(1);
    const logins = state.db
      .prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE event = 'GOOGLE_LOGIN_SUCCESS' AND user_id = ?")
      .get(user.id) as { c: number };
    expect(logins.c).toBe(2);
  });

  it("rejects a disabled user", async () => {
    await seedUser("alice@example.com", true);
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    const row = state.db
      .prepare("SELECT metadata FROM audit_logs WHERE event = 'GOOGLE_LOGIN_REJECTED'")
      .get() as { metadata: string };
    expect(JSON.parse(row.metadata).reason).toBe("disabled_user");
    expect(res.status).toBe(302);
  });

  it("clears the google_oauth_state cookie after a successful callback", async () => {
    await seedUser("alice@example.com");
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    const cleared = res.cookies.get("google_oauth_state");
    expect(cleared).toBeDefined();
    expect(cleared!.maxAge).toBe(0);
  });

  it("does not leak the auth code or client secret in the redirect target", async () => {
    await seedUser("alice@example.com");
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    const res = await runGoogleCallback(cookie.value, { code: "topsecretcode", state: parsed.state });
    const location = res.headers.get("location")!;
    expect(location).not.toContain("topsecretcode");
    expect(location).not.toContain("test-secret");
  });

  it("stores only the hashed session token", async () => {
    await seedUser("alice@example.com");
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    const raw = res.cookies.get("dm_session")!.value;
    const row = state.db.prepare("SELECT token_hash FROM sessions LIMIT 1").get() as {
      token_hash: string;
    };
    expect(row.token_hash).not.toBe(raw);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe("Google login interacts with the rest of auth", () => {
  it("password login still works with Google enabled", async () => {
    await ensureAdminUser(state.db, config);
    const res = await loginPost(
      new NextRequest("http://localhost/api/auth/login", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "9.9.9.9",
          origin: "http://localhost",
          host: "localhost",
        },
        body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
      })
    );
    expect(res.status).toBe(200);
    expect(res.cookies.get("dm_session")).toBeDefined();
  });

  it("session introspection reports the Google-signed-in user", async () => {
    await seedUser("alice@example.com");
    const { cookie } = await startAndGetStateCookie();
    const parsed = JSON.parse(cookie.value) as { state: string };
    const res = await runGoogleCallback(cookie.value, { code: "c", state: parsed.state });
    state.cookie = res.cookies.get("dm_session")!.value;

    const session = await sessionGet();
    const body = await session.json();
    expect(body.data.authenticated).toBe(true);
    expect(body.data.user.email).toBe("alice@example.com");
  });

  it("logs a Google failure with only safe metadata", async () => {
    await runGoogleCallback(null);
    const rows = state.db.prepare("SELECT event, metadata, user_id FROM audit_logs").all() as {
      event: string;
      metadata: string | null;
      user_id: string | null;
    }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row.event).toMatch(/^(GOOGLE_|LOGIN_|ADMIN_)/);
      if (row.metadata) {
        const parsed = JSON.parse(row.metadata) as Record<string, string>;
        for (const value of Object.values(parsed)) {
          expect(value).not.toContain("test-secret");
          expect(value).not.toContain("google-sub-1");
        }
      }
    }
  });
});