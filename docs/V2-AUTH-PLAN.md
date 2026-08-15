# Docker Manager V2 — Authentication & Access Control

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a self-hosted admin authentication layer (login, sessions, roles, password change, rate limiting) around the existing read-only Docker Manager V1, with zero Docker mutations.

**Architecture:** SQLite (better-sqlite3) persists users/sessions/audit events. Argon2id (`@node-rs/argon2`) hashes passwords. Opaque session tokens live in an `HttpOnly; Secure (prod); SameSite=Strict` cookie; only their SHA-256 hash is stored. `proxy.ts` does optimistic cookie-presence redirects; every page (DAL `requireAuth`) and every API route (`withAuthProvider`) performs the authoritative DB-backed check. Login is the only public page.

**Tech Stack:** Next.js 16.3.1 (App Router, `proxy.ts` convention), React 19, TypeScript, better-sqlite3, @node-rs/argon2, Vitest.

## Global Constraints

- Docker Manager remains **read-only**: no start/stop/restart/kill/rm/exec/pull/update/compose up/down/prune/image/volume/network deletions. All mutation verbs stay `405`.
- Do **not** modify the Docker provider architecture unless required for auth integration. `DOCKER_PROVIDER=mock` and `docker` must both keep working; redaction must not weaken.
- No external auth provider (no Google/GitHub/Auth0/Clerk/Supabase/Firebase). No remote VPS. Local dev env only.
- No hardcoded credentials, no plaintext password persistence, no default passwords. Bootstrap via `DOCKER_MANAGER_ADMIN_EMAIL` / `DOCKER_MANAGER_ADMIN_PASSWORD` env vars only; a missing password on first boot fails loudly; env vars never overwrite an existing account.
- Never log or return passwords, password hashes, session tokens, cookies, or authorization headers. Safe log strings only ("Login failed", "Login succeeded", "Session expired").
- Session DB must live outside source control (`data/`), be persisted, never served statically, and be added to `.gitignore`.
- Never store raw session tokens in the DB — store `sha256(token)`.
- `NEXT_PUBLIC_*` must never hold secrets. No public registration, no password-reset email.
- Do **not** commit or push. Leave the working tree dirty on `feature/v2-authentication` for review.
- Existing security headers must be preserved; no `Access-Control-Allow-Origin: *`; same-origin app.
- Existing 82 tests must keep passing; target ≥ 110 total tests.

---

## File Structure

```
data/                            # runtime SQLite database dir (gitignored, created at runtime)
src/
  proxy.ts                       # Next 16 optimistic auth redirects (cookie presence only)
  lib/
    db/
      index.ts                   # openDatabase(path), schema_migrations, migrate(db) (idempotent, versioned)
      db.test.ts
    auth/
      config.ts                  # getAuthConfig(env): env parsing + defaults (SESSION_TTL_HOURS, DATABASE_PATH, ...)
      config.test.ts
      password.ts                # hashPassword/verifyPassword wrapping @node-rs/argon2 (Argon2id)
      password.test.ts
      tokens.ts                  # generateSessionToken(), hashToken() (sha256)
      tokens.test.ts
      users.ts                   # findUserByEmail, createUser, updateLastLogin, setPasswordHash, setDisabled, listUsers
      users.test.ts
      sessions.ts                # createSession, getSessionUser, deleteSession, deleteUserSessions, touchSession
      sessions.test.ts
      bootstrap.ts               # ensureAdminUser(db): create admin from env once; fail clearly if env missing
      bootstrap.test.ts
      rate-limit.ts              # LoginRateLimiter (sliding window per IP+email, injectable clock)
      rate-limit.test.ts
      csrf.ts                    # verifySameOrigin(request) + buildCsrfMetadata
      csrf.test.ts
      require.ts                 # requireAuth() (reads cookie, DB check), requireRole(role), getSessionUser, sessionCookieOptions
      require.test.ts
      audit.ts                   # recordAuditEvent(db, event, userId?, metadata?) → audit_logs
      audit.test.ts
      api.ts                     # authApi helpers: withAuth(fn) returns 401 JSON, safe-log helpers
      api.test.ts
  app/
    api/auth/
      login/route.ts             # POST public, rate-limited
      logout/route.ts            # POST authenticated + CSRF
      session/route.ts           # GET safe session info
      change-password/route.ts   # POST authenticated + CSRF
    (app)/                       # route group: all protected pages, AppShell in (app)/layout.tsx
      layout.tsx                 # RefreshProvider + AppShell
      page.tsx                   # dashboard (moved from src/app/page.tsx)
      containers/  images/  volumes/  networks/  compose/  settings/
    (auth)/
      login/page.tsx             # public login page
  components/
    layout/user-menu.tsx         # client: email, role, Settings, Logout
    auth/login-form.tsx          # client: email/password form with states
    auth/settings-password-form.tsx  # client: password change form
  hooks/
    use-session.ts               # client session state (fetch /api/auth/session)
docs/
  V2-AUTH-PLAN.md                # this plan
```

---

## Dependency Justification

- **better-sqlite3** (SQLite): spec mandates SQLite for self-hosted single-node persistence; better-sqlite3 is mature, actively maintained, synchronous (ideal for request-scoped auth), and ships prebuilt binaries (verified on Node 25 / darwin-arm64). Zero external DB server.
- **@node-rs/argon2** (Argon2id): spec mandates Argon2id; this package is actively maintained, exposes `hash`/`verify` with Argon2id defaults, and ships NAPI prebuilt binaries (no node-gyp toolchain needed; verified working). Fallback if ever unavailable: bcrypt at cost ≥ 12 — not needed today.

Both are server-only; add to `next.config.ts` `serverExternalPackages`.

---

## Task Breakdown

### Task 1: Database layer (SQLite + migrations)

**Files:**
- Create: `src/lib/db/index.ts`
- Test: `src/lib/db/db.test.ts`
- Modify: `.gitignore` (add `data/`), `next.config.ts` (add `better-sqlite3`, `@node-rs/argon2` to `serverExternalPackages`)

**Interfaces:**
- `openDatabase(path: string): Database` — opens (WAL), creates `data/` dir if needed, runs migrations, returns db.
- `migrate(db: Database): void` — applies `MIGRATIONS` not yet recorded in `schema_migrations`, each in a transaction; idempotent; throws on missing DB dir when path not `:memory:`.
- `MIGRATIONS: { id: number; name: string; up: string }[]` — version 1 creates tables.
- `Database` type re-exported from better-sqlite3.
- `defaultDbPath = path.resolve(process.cwd(), "data", "docker-manager.db")`.

Schema (v1):

```sql
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin','viewer')),
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL,
  last_login_at TEXT,
  disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1))
);

CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  ip_hash     TEXT,
  user_agent  TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  event      TEXT NOT NULL,
  user_id    TEXT,
  created_at TEXT NOT NULL,
  metadata   TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_logs(event);

CREATE TABLE IF NOT EXISTS schema_migrations (
  id         INTEGER PRIMARY KEY,
  name       TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL
);
```

- **Step 1:** write `db.test.ts` — in-memory open runs migrations; running twice is idempotent; tables exist (`users`, `sessions`, `audit_logs`, `schema_migrations`); a new migration appended later applies only once (simulate by re-calling `migrate`).
- **Step 2:** run test → fails (module missing).
- **Step 3:** implement `src/lib/db/index.ts`.
- **Step 4:** run test → passes.
- **Step 5:** update `.gitignore` (`data/`), `next.config.ts` (`serverExternalPackages: ["dockerode","docker-modem","ssh2","better-sqlite3","@node-rs/argon2"]`).
- **Step 6:** `npm run test` green; `npm run lint` green.

### Task 2: Auth config

**Files:**
- Create: `src/lib/auth/config.ts`
- Test: `src/lib/auth/config.test.ts`

**Interfaces:**
```ts
export interface AuthConfig {
  sessionTtlMs: number;          // SESSION_TTL_HOURS * 3.6e6, default 24h
  sessionCookieName: string;     // default "dm_session"
  databasePath: string;          // DATABASE_PATH, default ./data/docker-manager.db
  adminEmail: string | null;     // DOCKER_MANAGER_ADMIN_EMAIL
  adminPassword: string | null;  // DOCKER_MANAGER_ADMIN_PASSWORD
  loginMaxAttempts: number;      // LOGIN_MAX_ATTEMPTS, default 5
  loginWindowMs: number;         // LOGIN_RATE_WINDOW_MS, default 15 min
  loginLockoutMs: number;        // LOGIN_LOCKOUT_MS, default 15 min
}
export function getAuthConfig(env: NodeJS.ProcessEnv = process.env): AuthConfig
export function parsePositiveInt(value: string | undefined, fallback: number): number
```
- **Step 1–4:** TDD — test defaults, custom env, invalid values fall back to defaults.
- **Step 5:** `npm run test`/`lint`.

### Task 3: Password hashing

**Files:**
- Create: `src/lib/auth/password.ts`
- Test: `src/lib/auth/password.test.ts`

**Interfaces:**
```ts
export async function hashPassword(password: string): Promise<string>   // Argon2id
export async function verifyPassword(hash: string, password: string): Promise<boolean>
export function isStrongPassword(password: string): { ok: boolean; reason?: string }
```
Policy (Task: password policy): min 12 chars, max 128; reject all-same-char, sequential runs (e.g. `abcdefghij`), and a small blocklist (`password`, `password123`, `changeme`, `admin`, `admin123`, `qwerty`, `12345678`, `letmein`, `changeme123`). Length over complexity; allow passphrases with spaces.

- **Step 1–4:** TDD — hash starts `$argon2id$`, verify true/false; policy tests.
- **Step 5:** `npm run test`/`lint`.

### Task 4: Token + session service

**Files:**
- Create: `src/lib/auth/tokens.ts`, `src/lib/auth/sessions.ts`
- Tests: `tokens.test.ts`, `sessions.test.ts`

**Interfaces (`tokens.ts`):**
```ts
export function generateSessionToken(): string   // 32 random bytes, base64url
export function hashToken(token: string): string // sha256 hex
```
**Interfaces (`sessions.ts`):**
```ts
export interface SessionUser { id: string; email: string; role: "admin" | "viewer"; }
export function createSession(db, userId, opts?: { ip?: string; userAgent?: string; ttlMs?: number }): { token: string; expiresAt: Date }
export function getSessionUser(db, token: string | null | undefined): { user: SessionUser; sessionId: string } | null
export function deleteSession(db, token: string | null): boolean
export function deleteUserSessions(db, userId: string): number
export function touchSession(db, sessionId: string, slidingWindowMs: number): void
export function ipHash(ip: string | undefined): string | null
```
Session creation stores `token_hash = hashToken(token)`, `expires_at = now + ttl`. `getSessionUser` hashes token, finds non-expired session, joins user, rejects `disabled=1`, updates `last_seen_at`, and slides `expires_at` to `now+ttl` only when `expires_at - now < ttl/2`. Returns null on any failure.

- **Step 1–4:** TDD — token uniqueness/entropy, hash determinism; create→validate roundtrip; wrong token null; expired null; disabled user null; delete invalidates; deleteUserSessions; sliding behavior with injected `now`.
- **Step 5:** `npm run test`/`lint`.

### Task 5: Users + bootstrap

**Files:**
- Create: `src/lib/auth/users.ts`, `src/lib/auth/bootstrap.ts`
- Tests: `users.test.ts`, `bootstrap.test.ts`

**Interfaces (`users.ts`):**
```ts
export interface UserRow { id: string; email: string; password_hash: string; role: "admin"|"viewer"; created_at: string; updated_at: string; last_login_at: string | null; disabled: boolean; }
export function findUserByEmail(db, email: string): UserRow | null
export function findUserById(db, id: string): UserRow | null
export function createUser(db, opts: { email: string; passwordHash: string; role: "admin"|"viewer" }): UserRow
export function updateLastLogin(db, userId: string, at: Date): void
export function setPasswordHash(db, userId: string, passwordHash: string): void
```
**Interfaces (`bootstrap.ts`):**
```ts
export function countUsers(db): number
export function ensureAdminUser(db, config: AuthConfig): { created: boolean; email: string }
```
`ensureAdminUser`: if `countUsers(db) > 0` → return `{ created: false, email: findAdminEmail }`. If zero users and `config.adminEmail`/`config.adminPassword` missing/empty → throw `AdminBootstrapError` with actionable message (never a default password). Else `hashPassword`, `createUser` with role `admin`. Env change later never overwrites (guarded by the user-count check).

- **Step 1–4:** TDD — create/find; bootstrap creates admin once; second call no-op; missing env throws; empty password throws; existing account + changed env does not overwrite hash.
- **Step 5:** `npm run test`/`lint`.

### Task 6: Rate limiter

**Files:**
- Create: `src/lib/auth/rate-limit.ts`
- Test: `src/lib/auth/rate-limit.test.ts`

**Interfaces:**
```ts
export type RateLimitResult = { allowed: boolean; retryAfterMs: number | null; attemptsRemaining: number };
export class LoginRateLimiter {
  constructor(config: { maxAttempts: number; windowMs: number; lockoutMs: number }, now: () => number = Date.now)
  check(key: string): RateLimitResult
  recordFailure(key: string): RateLimitResult
  reset(key: string): void
  prune(): void   // drop expired entries (called periodically/on check)
}
```
Sliding window per key: failures with timestamps; if attempts ≥ max in window → locked until `lastFailure + lockoutMs`; `check` returns `allowed:false` + `retryAfterMs`; `reset` on login success. In-memory Map, `prune` bounds growth. Applies to IP and to normalized email keys. Document: single-node memory-safe, TTL-based cleanup, does not touch authenticated API polling.

- **Step 1–4:** TDD — allows under threshold; blocks at threshold; lockout with retryAfter; reset after success; window expiry frees; prune removes stale.
- **Step 5:** `npm run test`/`lint`.

### Task 7: CSRF + requireAuth + cookie options

**Files:**
- Create: `src/lib/auth/csrf.ts`, `src/lib/auth/require.ts`
- Tests: `csrf.test.ts`, `require.test.ts`

**Interfaces (`csrf.ts`):**
```ts
export function verifySameOrigin(request: Request): boolean
// true when: Origin header absent (non-browser clients that we accept) OR Origin host === request host (Host header)
```
State-changing auth endpoints require same-origin. Document: primary defense = `SameSite=Strict`; active enforcement = Origin/Host match; upgrade path to double-submit tokens (random `dm_csrf` cookie + `x-dm-csrf` header) documented for when Docker mutations arrive in V3/V4.

**Interfaces (`require.ts`):**
```ts
export const SESSION_COOKIE = "dm_session";
export function sessionCookieOptions(ttlMs: number): { httpOnly: true; secure: boolean; sameSite: "strict"; path: "/"; maxAge: number }
export async function requireAuth(): Promise<{ user: SessionUser; sessionId: string } | null>
// reads (await cookies()).get(SESSION_COOKIE)?.value → getSessionUser(openDatabase())
export function requireRole(user: SessionUser | null, role: "admin" | "viewer"): boolean
```
- **Step 1–4:** TDD — cookie options attributes (httpOnly, secure depends on NODE_ENV, sameSite strict, path /, maxAge=ttl); csrf same-origin matrix; requireRole admin/viewer.
- **Step 5:** `npm run test`/`lint`.

### Task 8: Auth API helpers + route handlers

**Files:**
- Create: `src/lib/auth/api.ts`
- Modify: `src/app/api/auth/login/route.ts`, `logout/route.ts`, `session/route.ts`, `change-password/route.ts`
- Tests: `src/lib/auth/api.test.ts` (pure parts) — route handlers covered in Task 12.

**Interfaces (`api.ts`):**
```ts
export function unauthorized(): NextResponse          // 401 JSON { error: { code: "UNAUTHORIZED", message: "Authentication required." } }
export async function withAuth<T>(fn: (session: { user: SessionUser; sessionId: string }) => Promise<NextResponse>): Promise<NextResponse>
export function safeLog(event: "Login failed" | "Login succeeded" | "Session expired" | "Logout" | "Password changed", extra?: Record<string, string>): void
```
Login route logic: parse JSON body `{ email, password }`; validate shape (400 on malformed); rate-limit by `ipKey` (hashed IP) and `emailKey`; generic failure "Invalid email or password." (same for unknown email + wrong password — enumeration resistance); on success: reset limiter, `updateLastLogin`, `createSession`, set cookie via `NextResponse.json(...); res.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(ttl))`, record audit `LOGIN_SUCCESS`, `safeLog("Login succeeded")`. On failure: `recordFailure`, audit `LOGIN_FAILURE`, `safeLog("Login failed")` (no email in log). 429 for rate-limited.

Session route: returns `{ authenticated: false }` or `{ authenticated: true, user: { id, email, role } }` (never hash/token).

Logout: `withAuth` + `verifySameOrigin`; delete session row; clear cookie (maxAge 0); audit `LOGOUT`; 200 `{ ok: true }`.

Change-password: `withAuth` + `verifySameOrigin`; body `{ currentPassword, newPassword, confirmPassword }`; verify current (`verifyPassword`), policy check, confirm match; `setPasswordHash`, `deleteUserSessions` (all sessions incl. current), create fresh session + set cookie; audit `PASSWORD_CHANGED`; 200 `{ ok: true }`. Generic 400 on any invalid input.

- **Step 1–4:** TDD for `unauthorized()` JSON shape, `withAuth` wiring (mocked `requireAuth`), `safeLog` output format.
- **Step 5:** `npm run test`/`lint`.

### Task 9: Protect existing API routes

**Files:**
- Modify: `src/lib/api.ts` (add `withAuthProvider`)
- Modify: `src/app/api/{system,containers,[id],[id]/logs,[id]/stats,images,volumes,networks,compose}/route.ts` GET handlers → `withAuthProvider(...)`

**Interfaces (`api.ts`):**
```ts
export async function withAuthProvider<T>(fn: (provider) => Promise<T>): Promise<NextResponse>
// await requireAuth(); if (!session) return unauthorized(); else return withProvider(fn)
```
No behavior change when authenticated; unauthenticated GET → 401 JSON (never HTML redirect).

- **Step 1:** edit routes + `api.ts`.
- **Step 2:** `npm run build` + existing tests green.

### Task 10: Proxy (optimistic) + page protection + route group restructure

**Files:**
- Create: `src/proxy.ts`
- Modify: `src/app/layout.tsx` (remove AppShell/RefreshProvider wrapper)
- Create: `src/app/(app)/layout.tsx` (RefreshProvider + AppShell)
- Move: `src/app/page.tsx` → `src/app/(app)/page.tsx`; `containers/`, `images/`, `volumes/`, `networks/`, `compose/` → `src/app/(app)/…`
- Modify: every protected page to call `requireAuth()` and `redirect("/login")` when null.
- Create: `src/app/(auth)/login/page.tsx` (Task 11)

**Proxy logic (Next 16, Node runtime, no shared-module/DB reliance):**
```
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isProtected = pathname === "/" || ["/containers","/images","/volumes","/networks","/compose","/settings"].some(p => pathname === p || pathname.startsWith(p + "/"));
  const hasCookie = req.cookies.has(SESSION_COOKIE);
  if (isProtected && !hasCookie) return NextResponse.redirect(new URL("/login", req.nextUrl));
  return NextResponse.next();
}
export const config = { matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*\\.svg$).*)"] };
```
No `/login`→`/` redirect in proxy (loop-free; the login page client-checks `/api/auth/session`). API excluded — handlers return 401 JSON. Page-level `requireAuth()` is the authoritative check; stale cookie → page redirects to `/login` (no loop).

Protected pages (each currently `force-dynamic`): add at top:
```ts
const session = await requireAuth();
if (!session) redirect("/login");
```
Pages: `(app)/page.tsx`, `(app)/containers/page.tsx`, `(app)/containers/[id]/page.tsx`, `(app)/images/page.tsx`, `(app)/volumes/page.tsx`, `(app)/networks/page.tsx`, `(app)/compose/page.tsx`, `(app)/settings/page.tsx`.

- **Step 1–2:** restructure + proxy; `npm run build` green; `npm run test` green.
- **Step 3:** verify unauthenticated `/` → 307 → `/login` via dev server curl (manual check later in final verification).

### Task 11: Login page

**Files:**
- Create: `src/app/(auth)/login/page.tsx`, `src/components/auth/login-form.tsx`

Login form: centered card, Docker Manager branding (app icon + name), Email + Password fields, "Sign in" button; states: idle/loading/error; generic error "Invalid email or password."; 429 message "Too many attempts. Try again later."; on success `router.replace("/")`; on mount fetch `/api/auth/session`; if authenticated → redirect `/`. Matches existing design language (card, muted text, dark-first theme, `Button`, `Input`, `Label`).

- **Step 1:** implement page + form.
- **Step 2:** `npm run build`.

### Task 12: Session hook + user menu + settings

**Files:**
- Create: `src/hooks/use-session.ts` (client; `{ user, loading, refresh }` from `/api/auth/session`)
- Create: `src/components/layout/user-menu.tsx` (dropdown: email, role badge, Settings, Logout)
- Modify: `src/components/layout/topbar.tsx` (add `<UserMenu />`)
- Create: `src/app/(app)/settings/page.tsx` (protected; account info card + password-change form)
- Create: `src/components/auth/settings-password-form.tsx`

Password change UX: current/new/confirm; success → brief "Password updated. Signed back in." (sessions re-issued); errors: "Current password is incorrect.", policy reasons, "Passwords do not match.".

- **Step 1–2:** implement; `npm run build`.

### Task 13: Security test suite (route-level)

**Files:**
- Create: `src/lib/auth/routes.test.ts`

Use `vi.mock` of the auth require/db modules to exercise route handlers:
- `POST /api/auth/login` wrong password → 401; unknown email → 401 with identical body; malformed body → 400; happy path → 200 + `Set-Cookie` with `HttpOnly; SameSite=Strict; Path=/`; rate limit exceeded → 429.
- `GET /api/auth/session` no cookie → `{ authenticated: false }`; valid → user (id/email/role only).
- `POST /api/auth/logout` unauthenticated → 401; cross-origin Origin → 403; valid → 200 + cookie cleared.
- `POST /api/auth/change-password` unauthenticated → 401; wrong current → 400; success → 200, all sessions invalidated (via mocked session store assert), fresh cookie set.
- Protected data route (`/api/system`) unauthenticated → 401 JSON (not HTML/redirect); authenticated → 200 envelope.
- No password/token/hash in any response body.

### Task 14: Documentation + `.env.example` + `.gitignore`

**Files:**
- Modify: `.env.example` (bootstrap vars + MUST-change warning)
- Modify: `.gitignore` (`data/`)
- Modify: `README.md` (auth feature, bootstrap process, env table, DB persistence/backup, HTTPS + reverse proxy + rate-limit-at-proxy + auth requirement)
- Modify: `docs/IMPLEMENTATION.md` (auth architecture, DB, CSRF strategy, rate limiting, audit foundation, dependency rationale, backup note)
- Create: `docs/AUTH-OPERATIONS.md` (bootstrap, recovery strategy without email reset — regenerate via direct DB action documented, password change, backups)

### Task 15: Final verification

Run `npm run lint`, `npm run test`, `npm run build`. Manual smoke (local dev, mock provider): unauthenticated browser → `/login`; login with bootstrap admin → dashboard; logout → `/login`; `/api/system` without cookie → 401; with cookie → works; expired session → 401; password change works and invalidates other sessions; mock + real provider still work; redaction intact (`********`). Show `git status` / `git diff --stat` / `git diff`. Do NOT commit/push.

---

## Self-Review Notes

- **Spec coverage:** all 44 sections map to a task: deps+rationale (Global Constraints / Dependency Justification), SQLite (T1), schema incl. future multi-user + roles + audit (T1/T5), Argon2id (T3), sessions hash-only + sliding (T4), bootstrap safety (T5/T14), rate limiting (T6/T13), login page + states (T11), route protection + 401 vs redirect (T9/T10), proxy optimistic (T10), requireAuth/requireRole (T7), logout invalidation (T4/T8), CSRF strategy (T7/T8), CORS none (constraint), headers preserved + CSP at proxy documented (T14), settings/password change (T12/T8), password policy (T3), audit foundation (T1/T8), tests ≥110 (all tasks), env examples (T14), backup doc (T14), migration idempotent (T1), no registration/reset (constraint + T14 recovery doc), feature branch + no commit (constraint).
- **Placeholder scan:** no TBD/TODO; every task names exact files, functions, signatures.
- **Type consistency:** `requireAuth() → { user, sessionId } | null`; `getSessionUser(db, token)`; `createSession(db, userId, opts)`; `hashToken`/`generateSessionToken`; `AuthConfig` shared by config/bootstrap/require; `withAuthProvider` returns `NextResponse`.