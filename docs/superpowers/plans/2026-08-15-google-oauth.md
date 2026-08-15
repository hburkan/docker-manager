# Google OAuth/OIDC (V2.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add "Continue with Google" OAuth/OIDC sign-in to Docker Manager V2 that validates the Google identity, maps it to existing Docker Manager users, and issues the existing `dm_session` cookie — without a second session system and without weakening password login or Docker read-only behavior.

**Architecture:** A server-side Authorization Code OIDC flow using `openid-client`. Google ID-token validation (signature, issuer, audience, expiry, nonce, state) is delegated to `openid-client`. A pure `google-login.ts` module owns the allow-list policy, account resolution/linking, session creation, and audit events so it is testable without any network. The login page shows the Google button only when fully configured. State/nonce live in a short-lived `HttpOnly`/`SameSite=Lax` cookie scoped to `/api/auth/google`.

**Tech Stack:** `openid-client` (adds `jose`), Next.js 16.3.1, better-sqlite3, Vitest (node env), existing `@/lib/auth/*`.

## Global Constraints

- Do **not** start V3, add multi-server/SSH/remote Docker/TOTP, or modify Docker read/write behavior.
- Keep password login intact. Do **not** create a second session system — Google login must create the existing `dm_session` cookie (SHA-256 token stored, raw token never stored/logged/returned).
- Do **not** store Google access/refresh tokens (the app calls no Google APIs). Only the stable `sub` and verified email are persisted.
- Never trust client-provided email; only claims from the validated ID token.
- Use a well-maintained OIDC library — **no** hand-rolled OAuth crypto. `openid-client` v6+.
- `GOOGLE_AUTH_ENABLED=false` default; `GOOGLE_CLIENT_ID/SECRET/REDIRECT_URI` placeholders only in `.env.example`. Never commit real credentials.
- Allow-list policy: `email_verified===true` AND (email ∈ `GOOGLE_ALLOWED_EMAILS` OR domain ∈ `GOOGLE_ALLOWED_DOMAINS`). If neither list is configured, Google login fails safely. Never auto-create users; never reveal whether an account exists.
- Identity linking: table `user_identities`, `UNIQUE(provider, provider_subject)`; Google key is the `sub`, not email. Migration must be idempotent (schema_migrations v2).
- Routes: `GET /api/auth/google/start` and `GET /api/auth/google/callback`. Safe generic error messages only. Audit events `GOOGLE_LOGIN_SUCCESS`, `GOOGLE_LOGIN_FAILURE`, `GOOGLE_ACCOUNT_LINKED`, `GOOGLE_LOGIN_REJECTED` (metadata = safe labels only).
- Minimum 31 tests; existing 168 tests must stay green; `npm run lint` + `npm run test` + `npm run build` all pass. Do not commit/push/modify main. Dev server may be running on :3000.

---

### Task 1: Add `openid-client` and externalize it

**Files:**
- Modify: `package.json` (dependency), `next.config.ts:12-18`

- [ ] **Step 1: Install the library**

```bash
npm install openid-client
```

Expected: adds `"openid-client": "^6.x"` to `dependencies` and brings in `jose`.

- [ ] **Step 2: Externalize it from the Next server bundle**

In `next.config.ts`, add `"openid-client"` and `"jose"` to `serverExternalPackages` (it is a Node-only HTTP/OIDC client):

```ts
serverExternalPackages: [
  "dockerode",
  "docker-modem",
  "ssh2",
  "better-sqlite3",
  "@node-rs/argon2",
  "openid-client",
  "jose",
],
```

### Task 2: Extend `AuthConfig` with Google settings

**Files:**
- Modify: `src/lib/auth/config.ts`

- [ ] **Step 1: Add fields and parsing**

```ts
export interface AuthConfig {
  sessionTtlMs: number;
  sessionCookieName: string;
  databasePath: string;
  adminEmail: string | null;
  adminPassword: string | null;
  loginMaxAttempts: number;
  loginWindowMs: number;
  loginLockoutMs: number;
  googleAuthEnabled: boolean;
  googleClientId: string | null;
  googleClientSecret: string | null;
  googleRedirectUri: string | null;
  googleAllowedEmails: string[];
  googleAllowedDomains: string[];
}

function parseCsv(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter((item) => item.length > 0);
}

export function getAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const ttlHours = parsePositiveInt(env.SESSION_TTL_HOURS, DEFAULT_SESSION_TTL_HOURS);
  return {
    sessionTtlMs: ttlHours * 60 * 60 * 1000,
    sessionCookieName: env.SESSION_COOKIE_NAME?.trim() || "dm_session",
    databasePath: env.DATABASE_PATH?.trim() || "data/docker-manager.db",
    adminEmail: env.DOCKER_MANAGER_ADMIN_EMAIL?.trim() || null,
    adminPassword: env.DOCKER_MANAGER_ADMIN_PASSWORD || null,
    loginMaxAttempts: parsePositiveInt(env.LOGIN_MAX_ATTEMPTS, DEFAULT_LOGIN_MAX_ATTEMPTS),
    loginWindowMs: parsePositiveInt(env.LOGIN_RATE_WINDOW_MS, DEFAULT_LOGIN_WINDOW_MS),
    loginLockoutMs: parsePositiveInt(env.LOGIN_LOCKOUT_MS, DEFAULT_LOGIN_LOCKOUT_MS),
    googleAuthEnabled: env.GOOGLE_AUTH_ENABLED?.trim().toLowerCase() === "true",
    googleClientId: env.GOOGLE_CLIENT_ID?.trim() || null,
    googleClientSecret: env.GOOGLE_CLIENT_SECRET?.trim() || null,
    googleRedirectUri: env.GOOGLE_REDIRECT_URI?.trim() || null,
    googleAllowedEmails: parseCsv(env.GOOGLE_ALLOWED_EMAILS),
    googleAllowedDomains: parseCsv(env.GOOGLE_ALLOWED_DOMAINS),
  };
}
```

- [ ] **Step 2: Add config unit tests** (`src/lib/auth/config.test.ts`, appended to the existing suite — verify it still passes):

```ts
it("parses Google OAuth settings", () => {
  const cfg = getAuthConfig({
    GOOGLE_AUTH_ENABLED: "true",
    GOOGLE_CLIENT_ID: " client-id ",
    GOOGLE_CLIENT_SECRET: "secret",
    GOOGLE_REDIRECT_URI: "http://localhost/api/auth/google/callback",
    GOOGLE_ALLOWED_EMAILS: " Alice@Example.com , bob@example.com ",
    GOOGLE_ALLOWED_DOMAINS: " example.com ,Corp.Example ",
  });
  expect(cfg.googleAuthEnabled).toBe(true);
  expect(cfg.googleClientId).toBe("client-id");
  expect(cfg.googleClientSecret).toBe("secret");
  expect(cfg.googleAllowedEmails).toEqual(["alice@example.com", "bob@example.com"]);
  expect(cfg.googleAllowedDomains).toEqual(["example.com", "corp.example"]);
});

it("disables Google OAuth by default", () => {
  const cfg = getAuthConfig({});
  expect(cfg.googleAuthEnabled).toBe(false);
  expect(cfg.googleAllowedEmails).toEqual([]);
  expect(cfg.googleAllowedDomains).toEqual([]);
});
```

### Task 3: Migration v2 — `user_identities`

**Files:**
- Modify: `src/lib/db/index.ts:11-50`, `src/lib/db/db.test.ts`

- [ ] **Step 1: Add the migration**

```ts
{
  id: 2,
  name: "google-identities",
  up: `
    CREATE TABLE IF NOT EXISTS user_identities (
      id               TEXT PRIMARY KEY,
      user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider         TEXT NOT NULL,
      provider_subject TEXT NOT NULL,
      provider_email   TEXT NOT NULL,
      created_at       TEXT NOT NULL,
      updated_at       TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_user_identities_provider_subject
      ON user_identities(provider, provider_subject);
    CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
  `,
},
```

- [ ] **Step 2: Update `db.test.ts`** (it asserts exact migration counts):

- add `expect(names).toContain("user_identities");`
- "records applied migrations exactly once" → `expect(rows).toHaveLength(2);` and `expect(rows[1].name).toBe("google-identities");`
- "is idempotent" → `expect(count.c).toBe(2);`

### Task 4: `src/lib/auth/identities.ts`

**Files:**
- Create: `src/lib/auth/identities.ts`
- Test: `src/lib/auth/identities.test.ts`

```ts
import type { Database } from "better-sqlite3";
import { randomUUID } from "node:crypto";

export interface UserIdentityRow {
  id: string;
  user_id: string;
  provider: string;
  provider_subject: string;
  provider_email: string;
  created_at: string;
  updated_at: string;
}

interface IdentityRecord {
  id: string;
  user_id: string;
  provider: string;
  provider_subject: string;
  provider_email: string;
  created_at: string;
  updated_at: string;
}

export function findIdentity(
  db: Database,
  provider: string,
  subject: string
): UserIdentityRow | null {
  const row = db
    .prepare(
      "SELECT * FROM user_identities WHERE provider = ? AND provider_subject = ?"
    )
    .get(provider, subject) as IdentityRecord | undefined;
  return row ?? null;
}

export function countIdentities(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM user_identities").get() as { c: number };
  return row.c;
}

export function linkIdentity(
  db: Database,
  userId: string,
  provider: string,
  subject: string,
  email: string
): UserIdentityRow {
  const existing = findIdentity(db, provider, subject);
  if (existing) return existing;
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `INSERT INTO user_identities (id, user_id, provider, provider_subject, provider_email, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, provider, subject, email, now, now);
  const row = findIdentity(db, provider, subject);
  if (!row) throw new Error("Failed to create identity");
  return row;
}
```

Tests (in-memory DB, seed a user): creates a row; is idempotent when re-linked with the same `(provider, subject)`; enforces the unique constraint across different users.

### Task 5: `src/lib/auth/google-oauth.ts` — OIDC boundary

**Files:**
- Create: `src/lib/auth/google-oauth.ts`
- Test: `src/lib/auth/google-oauth.test.ts` (mocks `openid-client`)

> **Implemented note (2026):** the installed `openid-client` **v6.x has a rewritten functional API**
> (no `Issuer`/`Client`/`generators`). The implementation uses `discovery(server, clientId,
> { client_secret, redirect_uris })` → `Configuration`, `buildAuthorizationUrl(config, parameters)`,
> `authorizationCodeGrant(config, currentUrl, { expectedState, expectedNonce })` (which performs
> signature/iss/aud/exp/nonce/state validation), `randomState()`/`randomNonce()`, and
> `allowInsecureRequests(config)`. The tests mock these six functions; the intent below (state
> pre-check before the token request, claims shape validation, `invalid_state`/`invalid_callback`
> reasons) is unchanged.

This is the **only** module that touches `openid-client`; every other module and route is tested against it.

```ts
import { Issuer, type Client } from "openid-client";
import type { AuthConfig } from "./config";

export const GOOGLE_ISSUER_URL = "https://accounts.google.com";

export const GOOGLE_OAUTH_COOKIE = "google_oauth_state";

export type GoogleOAuthFailureReason = "invalid_state" | "invalid_callback";

export class GoogleAuthError extends Error {
  constructor(message: string, public readonly reason: GoogleOAuthFailureReason) {
    super(message);
    this.name = "GoogleAuthError";
  }
}

export interface GoogleVerifiedClaims {
  sub: string;
  email: string;
  email_verified: boolean;
}

export function googleAuthEnabled(config: AuthConfig): boolean {
  return (
    config.googleAuthEnabled &&
    !!config.googleClientId &&
    !!config.googleClientSecret &&
    !!config.googleRedirectUri
  );
}

export function generateGoogleStateAndNonce(): { state: string; nonce: string } {
  return {
    state: randomBytes(24).toString("base64url"),
    nonce: randomBytes(24).toString("base64url"),
  };
}

export function googleOauthCookieOptions(): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/api/auth/google";
  maxAge: number;
} {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/auth/google",
    maxAge: 600,
  };
}

export function clearGoogleOauthCookieOptions(): {
  httpOnly: true;
  secure: boolean;
  sameSite: "lax";
  path: "/api/auth/google";
  maxAge: 0;
} {
  return { ...googleOauthCookieOptions(), maxAge: 0 };
}

async function getGoogleClient(config: AuthConfig): Promise<Client> {
  const issuer = await Issuer.discover(GOOGLE_ISSUER_URL);
  return new issuer.Client({
    client_id: config.googleClientId!,
    client_secret: config.googleClientSecret!,
    redirect_uris: [config.googleRedirectUri!],
    response_types: ["code"],
  });
}

export async function buildAuthorizationUrl(
  config: AuthConfig,
  state: string,
  nonce: string
): Promise<string> {
  const client = await getGoogleClient(config);
  return client.authorizationUrl({
    scope: "openid email profile",
    state,
    nonce,
    redirect_uri: config.googleRedirectUri!,
    prompt: "select_account",
  });
}

export async function verifyGoogleCallback(
  config: AuthConfig,
  params: Record<string, string>,
  state: string,
  nonce: string
): Promise<GoogleVerifiedClaims> {
  const client = await getGoogleClient(config);
  const allParams = client.callbackParams(params);
  if (allParams.state !== state) {
    throw new GoogleAuthError("OAuth state mismatch", "invalid_state");
  }
  let tokenSet;
  try {
    tokenSet = await client.callback(config.googleRedirectUri!, allParams, { state, nonce });
  } catch {
    throw new GoogleAuthError("OIDC callback validation failed", "invalid_callback");
  }
  const claims = tokenSet.claims() as {
    sub?: unknown;
    email?: unknown;
    email_verified?: unknown;
  };
  if (
    typeof claims.sub !== "string" ||
    typeof claims.email !== "string" ||
    typeof claims.email_verified !== "boolean"
  ) {
    throw new GoogleAuthError("ID token missing required claims", "invalid_callback");
  }
  return { sub: claims.sub, email: claims.email, email_verified: claims.email_verified };
}
```

Tests (mock `openid-client`: `Issuer.discover` returns a fake `Client` whose `callbackParams` returns its input, `callback` returns `{ claims: () => claims }`, `authorizationUrl` returns a URL; throw from `callback` when a `failCallback` flag is set):
1. `googleAuthEnabled` true only when flag + all three creds present.
2. `googleAuthEnabled` false when disabled (default) or any cred missing.
3. `generateGoogleStateAndNonce` returns distinct, non-empty values.
4. `buildAuthorizationUrl` includes `state`, `nonce`, `redirect_uri`, `scope` containing `openid`.
5. `verifyGoogleCallback` throws `GoogleAuthError("invalid_state")` on state mismatch.
6. `verifyGoogleCallback` throws `GoogleAuthError("invalid_callback")` when `client.callback` throws.
7. `verifyGoogleCallback` returns normalized claims on success.
8. `verifyGoogleCallback` throws `invalid_callback` when claims lack `sub`/`email`/`email_verified`.

(Note: the mock client represents `openid-client`, which performs signature/iss/aud/exp/nonce verification in production; our module adds the state check and claims shape validation on top.)

### Task 6: `src/lib/auth/google-login.ts` — policy, resolution, finalize

**Files:**
- Create: `src/lib/auth/google-login.ts`
- Test: `src/lib/auth/google-login.test.ts`

```ts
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
```

Tests (in-memory DB; drive `config` by setting env and calling `getAuthConfig()`; seed users with `createUser` + a real Argon2 hash or a placeholder):
1. `evaluateGooglePolicy` → reject `unverified_email`.
2. `evaluateGooglePolicy` → reject `not_allowed` when no allow-lists configured.
3. `evaluateGooglePolicy` → allow email in `GOOGLE_ALLOWED_EMAILS` (case-insensitive).
4. `evaluateGooglePolicy` → allow domain in `GOOGLE_ALLOWED_DOMAINS` (case-insensitive).
5. `evaluateGooglePolicy` → reject `not_allowed` for other emails/domains.
6. `resolveGoogleUser` → returns existing identity-linked user, `linked:false`.
7. `resolveGoogleUser` → links by email (`linked:true`) and persists a `user_identities` row.
8. `resolveGoogleUser` → reject `unknown_user` (no account creation).
9. `resolveGoogleUser` → reject `disabled_user` for an identity path.
10. `resolveGoogleUser` → reject `disabled_user` for an email path.
11. `completeGoogleLogin` → creates a session, stores only the hash, records `GOOGLE_LOGIN_SUCCESS`.
12. `completeGoogleLogin` with `linked:true` → also records `GOOGLE_ACCOUNT_LINKED` (before SUCCESS).

### Task 7: Extend `AuditEvent`

**Files:**
- Modify: `src/lib/auth/audit.ts:3-9`

Add to the union:

```ts
| "GOOGLE_LOGIN_SUCCESS"
| "GOOGLE_LOGIN_FAILURE"
| "GOOGLE_ACCOUNT_LINKED"
| "GOOGLE_LOGIN_REJECTED"
```

### Task 8: `GET /api/auth/google/start`

**Files:**
- Create: `src/app/api/auth/google/start/route.ts`

```ts
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import {
  buildAuthorizationUrl,
  generateGoogleStateAndNonce,
  googleAuthEnabled,
  googleOauthCookieOptions,
  GOOGLE_OAUTH_COOKIE,
} from "@/lib/auth/google-oauth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const config = getAuthConfig();
  if (!googleAuthEnabled(config)) {
    return NextResponse.json(
      { error: { code: "NOT_FOUND", message: "Not found." } },
      { status: 404 }
    );
  }
  const { state, nonce } = generateGoogleStateAndNonce();
  let authorizationUrl: string;
  try {
    authorizationUrl = await buildAuthorizationUrl(config, state, nonce);
  } catch {
    return NextResponse.redirect(new URL("/login?google=error", req.url));
  }
  const res = NextResponse.redirect(authorizationUrl, 302);
  res.cookies.set(
    GOOGLE_OAUTH_COOKIE,
    JSON.stringify({ state, nonce }),
    googleOauthCookieOptions()
  );
  return res;
}
```

### Task 9: `GET /api/auth/google/callback`

**Files:**
- Create: `src/app/api/auth/google/callback/route.ts`

```ts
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
import { evaluateGooglePolicy, resolveGoogleUser, completeGoogleLogin } from "@/lib/auth/google-login";

export const dynamic = "force-dynamic";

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

  const params: Record<string, string> = {};
  for (const [key, value] of req.nextUrl.searchParams.entries()) {
    params[key] = value;
  }

  let claims;
  try {
    claims = await verifyGoogleCallback(config, params, state, nonce);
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
    ip: req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? undefined,
    userAgent: req.headers.get("user-agent") ?? undefined,
  });

  const res = NextResponse.redirect(new URL("/", req.url), 302);
  res.cookies.set(GOOGLE_OAUTH_COOKIE, "", clearGoogleOauthCookieOptions());
  res.cookies.set(config.sessionCookieName, token, sessionCookieOptions(config.sessionTtlMs));
  return res;
}
```

### Task 10: Login page + Google button

**Files:**
- Modify: `src/app/(auth)/login/page.tsx`, `src/components/auth/login-form.tsx`
- Test: `src/components/auth/login-form.test.tsx`, `vitest.config.mts`

- [ ] **Step 1: Extend Vitest to include `.tsx` tests**

```ts
include: ["src/**/*.test.{ts,tsx}"],
```

- [ ] **Step 2: Login page passes `googleEnabled`/`googleError`**

```tsx
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ google?: string }>;
}) {
  const { google } = await searchParams;
  const config = getAuthConfig();
  return (
    ...
    <LoginForm googleEnabled={googleAuthEnabled(config)} googleError={google === "error"} />
    ...
  );
}
```

- [ ] **Step 3: Login form renders the conditional Google button**

Add a `googleEnabled?: boolean` and `googleError?: boolean` prop. When `googleError`, show the generic alert `"Google sign-in failed. Please try again."`. When `googleEnabled`, render after the password form (before the submit button is fine; the divider goes above the button):

```tsx
{googleEnabled && (
  <div className="space-y-4">
    <div className="flex items-center gap-3">
      <div className="h-px flex-1 bg-border" />
      <span className="text-xs text-muted-foreground">or</span>
      <div className="h-px flex-1 bg-border" />
    </div>
    <Button variant="outline" className="w-full" render={<a href="/api/auth/google/start" />}>
      <GoogleIcon /> Continue with Google
    </Button>
  </div>
)}
```

`GoogleIcon` is a small inline 4-color SVG of the Google G (18px). The repo convention for polymorphic composition is the `render` prop (see `IMPLEMENTATION.md`).

- [ ] **Step 4: `login-form.test.tsx`** (uses `renderToStaticMarkup` from `react-dom/server`, mocks `next/navigation`):

```tsx
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
}));
```

Tests: button **absent** when `googleEnabled` falsy; button **present** with `href="/api/auth/google/start"` and text `Continue with Google` when truthy; generic error text rendered when `googleError` is true.

### Task 11: Route tests — full round trip + rejections

**Files:**
- Create: `src/app/api/auth/google/google-routes.test.ts`

Reuse the `auth-routes.test.ts` harness pattern: `vi.hoisted` env (`GOOGLE_AUTH_ENABLED=true`, `GOOGLE_CLIENT_ID=test-client`, `GOOGLE_CLIENT_SECRET=test-secret`, `GOOGLE_REDIRECT_URI=http://localhost/api/auth/google/callback`, `GOOGLE_ALLOWED_EMAILS=alice@example.com`, `LOGIN_MAX_ATTEMPTS=...`), `vi.mock("@/lib/db")` `getAppDb → state.db` (in-memory via `openDatabase(":memory:")`), and `vi.mock("openid-client")` with a fake `Client` as in Task 5. Hoisted mutable `claims` and `failCallback` reset in `beforeEach`. Craft callback requests as `new NextRequest("http://localhost/api/auth/google/callback?code=c&state=" + state, { headers: { cookie: "google_oauth_state=" + encodeURIComponent(cookieJson) } })`. For the round-trip, call the `start` route first and read `res.cookies.get("google_oauth_state")` to obtain the real state/nonce.

Test matrix (assert status/redirect URL, cookie presence/attributes, DB rows, audit events):
1. `start` → 404 when Google disabled.
2. `start` → 302 to Google, sets `google_oauth_state` cookie (httpOnly, `sameSite:lax`, path `/api/auth/google`, maxAge 600).
3. `callback` → 404 when Google disabled.
4. `callback` → missing state cookie ⇒ redirect `/login?google=error` + `GOOGLE_LOGIN_FAILURE invalid_state`.
5. `callback` → state mismatch (cookie valid, URL state different) ⇒ `GOOGLE_LOGIN_FAILURE invalid_state`.
6. `callback` → `failCallback` flag ⇒ `GOOGLE_LOGIN_FAILURE invalid_callback`.
7. `callback` → unverified email ⇒ `GOOGLE_LOGIN_REJECTED unverified_email`.
8. `callback` → allowed email but unknown user ⇒ `GOOGLE_LOGIN_REJECTED unknown_user`, no user created.
9. `callback` → allowed email, existing user ⇒ success: 302 `/`, `dm_session` cookie set (httpOnly, sameSite strict), session stored as SHA-256, `GOOGLE_ACCOUNT_LINKED` + `GOOGLE_LOGIN_SUCCESS`, one `user_identities` row.
10. `callback` → same `sub` again (identity already linked) ⇒ success, still one identity row, no duplicate.
11. `callback` → disabled user (identity path and email path) ⇒ `GOOGLE_LOGIN_REJECTED disabled_user`.
12. `callback` → unallowed email ⇒ `GOOGLE_LOGIN_REJECTED not_allowed`.
13. `callback` success ⇒ response body/headers never contain the session token, auth code, or client secret.
14. `callback` always clears the `google_oauth_state` cookie (maxAge 0).
15. Password login still works with Google enabled.
16. After Google login, `GET /api/auth/session` reports the user (existing session validation).

### Task 12: Docs + `.env.example`

**Files:**
- Modify: `.env.example`, `docs/AUTH-OPERATIONS.md`, `docs/IMPLEMENTATION.md`

`.env.example` — new `# --- Google sign-in (V2.1) ---` section: `GOOGLE_AUTH_ENABLED=false`, placeholders for `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (example `http://localhost:3000/api/auth/google/callback`), `GOOGLE_ALLOWED_EMAILS=`, `GOOGLE_ALLOWED_DOMAINS=` (comma-separated). Note "no real credentials".

`AUTH-OPERATIONS.md` — "Google sign-in" section: setup (console.cloud.google.com, Authorized redirect URI = the callback), env reference rows, policy explanation (verified email + allow-list, fail-closed when no allow-list, never auto-creates accounts, links by `sub` to existing account by email), security notes (state/nonce cookie, no Google tokens stored, `SameSite=Lax` because the callback is a top-level navigation), troubleshooting rows (callback redirected back with error ⇒ not authorized/unverified/invalid state; check audit log).

`IMPLEMENTATION.md` — update the auth storage (add `user_identities`), flow (Google OAuth), and route inventory (add `GET /api/auth/google/start`, `GET /api/auth/google/callback`), testing section, and design notes (OIDC validation delegated to `openid-client`; the fake client in tests stands in for signature/iss/aud/exp/nonce checks).

### Task 13: Verification + git safety + final report

- [ ] Run `npm run lint` (clean), `npm run test` (all pass, including the original 168), `npm run build` (green).
- [ ] `git status --short`, `git diff --stat`, `git diff --check` — confirm nothing committed; `.env.local` untouched; main untouched; no secrets in the diff.
- [ ] Final report with the explicit confirmations (password login works, Google uses the existing `dm_session`, no raw Google tokens stored, client secret not exposed, state/nonce validated, unauthorized/disabled rejected, Docker read-only, no remote VPS/production accessed, nothing committed/pushed, main untouched). **STOP.**