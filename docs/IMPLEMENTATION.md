# Docker Manager — Implementation Notes

## Goals & constraints

- **Read-only.** The UI shows "Read-only mode" and every mutating HTTP verb is rejected at the
  route layer with `405 METHOD_NOT_ALLOWED`.
- **Authenticated in V2.** Every page and API route requires a valid session cookie; the auth layer
  is server-side only and never weakens secret redaction.
- **Safe by default.** `DOCKER_PROVIDER` defaults to `mock`. A local development environment can
  always run the dashboard without touching a real Docker daemon.
- **Provider abstraction.** All data flows through a single `DockerProvider` interface, so the mock
  and the real engine behave identically from the UI's point of view.

## Provider architecture

```
src/lib/docker/
  provider.ts        DockerProvider interface (source + get*/list* methods)
  base-provider.ts   Default implementations for getComposeProjects / getStandaloneContainers
  mock-provider.ts   MockDockerProvider — deterministic, fixture-driven demo data
  docker-provider.ts DockerEngineProvider — dockerode, read-only, 3s stats TTL cache
  normalize.ts       Raw dockerode API → typed domain models + helpers
  labels.ts          Compose / aaPanel label parsing & source classification
  compose.ts         Project grouping, status computation, standalone detection
  mock-data.ts       19 container fixtures + images/volumes/networks/system info + log templates
  errors.ts          DockerProviderError + error codes + notFoundError()
  index.ts           getDockerProvider() factory with cached singleton
```

### Key decisions

- **Stats caching.** `DockerEngineProvider` wraps `container.stats()` with a 3s in-memory TTL cache
  (and degrades gracefully — a stopped container returns `null` stats). The UI polls the stats API
  every 5s, so the cache absorbs burst load.
- **Logs.** `dockerode` returns the multiplexed Docker log stream; `demuxDockerLogs()` parses the
  TTY header frames into `{ timestamp, stream, message }`. The client `LogViewer` polls
  `?lines=500&stream=all|stdout|stderr` and supports a live mode.
- **Version resolution.** Container version badges are derived from version-shaped env vars
  (`N8N_VERSION`, `STRAPI_VERSION`, `VERSION`, …) and fall back to image tags.
- **App source classification.** A container is `aapanel` if it carries the `createdBy=bt_apps`
  label, `compose` if it has Compose labels, otherwise `standalone`. Compose projects report
  `running | partial | degraded | stopped`.

### Security hardening

- **Secret redaction.** `normalize.ts` passes container `env`, `labels`, and `command` through
  `redact.ts` (`redactRecord` / `redactSensitiveTokens`) before anything leaves the server. Values
  whose key names match sensitive patterns are replaced with `********`; compose/version derivation
  runs on the raw values first so classification is unaffected.
- **Validation.** All container-id inputs (detail, logs, stats routes and the detail page) go through
  `isValidContainerId()` (`validate.ts`, `/^[a-fA-F0-9]{4,64}$/`); `DockerEngineProvider` additionally
  strips non-hex characters before calling dockerode.
- **Error sanitization.** `api.ts` redacts the Docker socket path and configured `DOCKER_HOST`/port
  from error `detail` and truncates it, so no daemon-connection internals reach the client.
- **Transport security.** `next.config.ts` sets baseline security headers on every response and
  disables `X-Powered-By`. dockerode is pinned to server-only code via `serverExternalPackages`.

## Authentication (V2)

### Storage

- SQLite at `DATABASE_PATH` (default `data/docker-manager.db`, git-ignored via `/data`). Versioned,
  idempotent migrations run on first open (`schema_migrations` bookkeeping table is created first).
- `users` — email, Argon2id password hash, role (`admin` | `viewer`), `disabled` flag.
- `sessions` — only `sha256(sessionToken)` is stored, never the raw token. `ip_hash` stores
  `sha256(ip)`, never the raw IP.
- `user_identities` — external-provider links (V2.1): `UNIQUE(provider, provider_subject)`. Google
  accounts are keyed by the stable `sub`, with the verified email stored for provenance.
- `audit_logs` — `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `LOGOUT`, `PASSWORD_CHANGED` (and session
  expiry) events with a user id and JSON metadata. V2.1 adds `GOOGLE_LOGIN_SUCCESS`,
  `GOOGLE_LOGIN_FAILURE`, `GOOGLE_ACCOUNT_LINKED`, `GOOGLE_LOGIN_REJECTED` (metadata holds safe
  reason labels only).

### Flow

- **Bootstrap** — `ensureAdminUser(db, config)` (`bootstrap.ts`). On an empty database the admin is
  created from `DOCKER_MANAGER_ADMIN_EMAIL`/`DOCKER_MANAGER_ADMIN_PASSWORD`; if those are missing it
  throws `AdminBootstrapError` (login returns the generic 401, and the app logs a clear message). It
  never overwrites an existing account, never creates a default password, and enforces the password
  policy.
- **Login** (`/api/auth/login`) — rate-limited per IP+email (in-memory sliding window, defaults
  5/15 min), then `verifyPassword` (Argon2id) or a constant-time-ish generic 401. Success issues a
  session cookie and records `LOGIN_SUCCESS`. Failures are all reported as
  `Invalid email or password.` to prevent account enumeration.
- **Sessions** — cookie `dm_session` (configurable), `HttpOnly`, `SameSite=Strict`, `Secure` in
  production, `Path=/`. `getSessionUser` validates the hash, checks expiry, slides when less than
  half the TTL remains, and bumps `last_seen_at`. Expired sessions are deleted.
- **Page protection** — the Next 16 proxy (`src/proxy.ts`) redirects unauthenticated page requests
  to `/login` (optimistic cookie-presence check only; it must stay light and never touch the DB).
  Each protected page additionally calls `requirePageAuth()` (real DB check → `redirect("/login")`).
- **API protection** — route handlers wrap provider calls in `withAuthProvider`/`withAuth`
  (`requireAuth` → `401` JSON, never a redirect). Public endpoints: `/api/auth/login`,
  `/api/auth/session`. State-changing endpoints (`logout`, `change-password`) also enforce
  `verifySameOrigin` (CSRF).
- **Change password** — requires the current password, enforces the policy, re-hashes with
  Argon2id, deletes all other sessions, and issues a fresh session cookie.
- **Google OAuth (V2.1)** — `GET /api/auth/google/start` generates a server-side state+nonce pair,
  stores it in a 10-min `HttpOnly`/`SameSite=Lax` cookie scoped to `/api/auth/google`, and redirects
  to Google. `GET /api/auth/google/callback` validates the state cookie, then lets `openid-client`
  validate the ID token (signature, issuer, audience, expiry, nonce); the app additionally requires
  `email_verified`, checks the allow-list (`GOOGLE_ALLOWED_EMAILS`/`GOOGLE_ALLOWED_DOMAINS`, fails
  closed if both empty), and resolves the local user — by existing `(google, sub)` identity, else by
  email (linking a `user_identities` row), and rejects unknown/disabled accounts. Success issues the
  normal `dm_session` cookie; no Google tokens are stored. Failures redirect to `/login?google=error`
  with only a generic message.
- **CSRF** — `SameSite=Strict` plus `verifySameOrigin` (Origin must match Host when present).
  No CORS is configured (defense in depth against cross-origin mutation). The OAuth callback relies
  on state validation instead of Origin checks (it is a top-level GET navigation).

### Design notes

- Rate limiting is in-memory per-process (acceptable for a single-node self-hosted app); the proxy
  remains the place for heavier per-IP limits.
- No registration, no email reset. The admin account is bootstrapped from environment only, and
  operators manage users directly in the DB if needed. Google OAuth is an *alternative* sign-in path
  that never auto-creates accounts — it links to users that already exist by email.
- OIDC verification is delegated to `openid-client` (no hand-rolled crypto). Our own code owns the
  allow-list policy, account linking, session creation, and audit events, which is what the tests
  exercise; tests stand in for Google via a fake `openid-client` client.
- Authorization: `requireRole(user, "admin")` exists for future admin-gated actions; today both
  roles see the full read-only dashboard.

## Multi-server (V3)

### Storage

- `docker_servers` (migration v3) — one row per engine: name/description, `connection_type`
  (`LOCAL_SOCKET | DOCKER_TLS | LEGACY_TCP`), `provider_kind` (`docker | mock`), socket/host/port,
  `tls_verify`, `enabled`, `status` (`UNKNOWN | ONLINE | OFFLINE | ERROR | DISABLED`), timestamps
  and a sanitized `last_error`. `mock_seed` exists for deterministic local/test isolation only — it
  is never settable through the API and never leaves the server/test boundary.
- `docker_server_credentials` — server id + `kind` (`TLS_PEM`) + an AES-256-GCM envelope
  (`{ v, keyVersion, iv, tag, data }`) wrapping the PEM values. The key is SHA-256-derived from
  `DOCKER_MANAGER_CREDENTIAL_KEY`. Missing key ⇒ `CREDENTIAL_KEY_MISSING`; TLS servers fail closed
  rather than serve plaintext.

### Resolution

- `DockerProviderFactory.create(row, creds?)` is the single connection boundary. It picks
  `DockerEngineProvider` (socket or TLS) or `MockDockerProvider` from `provider_kind`.
- `resolveServerProvider(db, config, serverId)` (service layer) is the only way a server-scoped page
  or API route obtains a provider: authorize → load row → fail if disabled → decrypt creds (TLS) →
  build provider. Credentials live in a request-scoped local variable only.
- `ensureDefaultServer(db)` auto-seeds one row when the table is empty (mock/local/TCP per
  `DOCKER_PROVIDER`/`DOCKER_HOST`). Legacy URLs 307-redirect server-side to the default server via
  `resolveLegacyServerId()`; with no rows they fall back to the classic `getDockerProvider()`.

### Routes

| Route | Notes |
| ----- | ----- |
| `GET/POST /api/servers` | list (any auth) / create (admin + CSRF) |
| `GET/PATCH/DELETE /api/servers/:id` | get/update/delete (mutations admin + CSRF) |
| `POST /api/servers/:id/test` | admin + CSRF; read-only `docker version`/`info` |
| `/api/servers/:serverId/{system,containers,images,volumes,networks,compose}` | server-scoped read-only data (auth; disabled → 403) |
| `/api/servers/:serverId/containers/:containerId/{logs,stats}` | server-scoped logs/stats |

Server-scoped data routes resolve only the requested `serverId`; a `serverId` never cross-contaminates
another server's data. `ServerView` contains no credential fields; responses, RSC props, audit
metadata, and errors carry only safe identifiers/labels.

## API contract

All responses use a stable envelope:

```jsonc
// success
{ "data": { /* resource */ }, "meta": { "timestamp": "...", "source": "mock|docker" } }

// error
{ "error": { "code": "DOCKER_UNAVAILABLE|CONTAINER_NOT_FOUND|BAD_REQUEST|...", "message": "..." } }
```

Route inventory (`src/app/api`):

| Route                          | Query                          | Notes                              |
| ------------------------------ | ------------------------------ | ---------------------------------- |
| `POST /api/auth/login`        | —                              | public, rate-limited, sets cookie  |
| `GET /api/auth/session`       | —                              | public, `{ authenticated, user }`  |
| `GET /api/auth/google/start`  | —                              | public, OAuth start → redirect to Google |
| `GET /api/auth/google/callback` | `code`, `state`              | public, OIDC validation → sets `dm_session` |
| `POST /api/auth/logout`        | —                              | CSRF, deletes session + cookie     |
| `POST /api/auth/change-password` | —                            | CSRF, re-hash, invalidates sessions |
| `GET /api/system`              | —                              | host + engine info                 |
| `GET /api/containers`          | —                              | enriched list (usage included)     |
| `GET /api/containers/:id`      | —                              | single container                  |
| `GET /api/containers/:id/logs` | `lines` 1–5000, `stream`, `timestamps` | demuxed log lines          |
| `GET /api/containers/:id/stats`| —                              | cached stats (3s TTL)              |
| `GET /api/images`              | —                              | enriched with container counts     |
| `GET /api/volumes`             | —                              | enriched with container names      |
| `GET /api/networks`            | —                              | —                                  |
| `GET /api/compose`             | —                              | `{ projects, standalone }`         |

Every data route also exports `POST/PUT/PATCH/DELETE` returning `405`. All data routes and
`/api/auth/logout` + `/api/auth/change-password` require a session; unauthenticated API access is
always `401` JSON.

## Rendering strategy

- Data pages are server components using `export const dynamic = "force-dynamic"` (Next 16 App
  Router) wrapped in `<Suspense>` with skeleton fallbacks.
- The dashboard, tables, log viewer, stats, search/filter/sort, and theme/refresh are client
  components.
- A tiny `RefreshProvider` bumps a `version` on manual refresh; hooks like `useSystemInfo`,
  `LogViewer`, and `StatsView` depend on it to refetch, keeping the whole app consistent.
- `useDataTable` provides client-side search, filter, and sort for every table.

## Testing

`npm run test` runs Vitest against the pure logic (no Docker or Next needed):

- `lib/format.test.ts` — byte/percent/uptime/relative-time formatting.
- `lib/docker/normalize.test.ts` — state fallback, image refs, version resolution, health parsing,
  port settings, log demux, command-token secret redaction.
- `lib/docker/labels.test.ts` — Compose/aaPanel label parsing and source classification.
- `lib/docker/compose.test.ts` — project grouping and status computation.
- `lib/docker/mock-provider.test.ts` — mock provider invariants over the fixtures.
- `lib/api.test.ts` — API envelope and error mapping.
- `lib/db/db.test.ts` — migrations are idempotent and produce the expected schema.
- `lib/auth/*.test.ts` — config, password policy/hash, tokens, users, sessions (create/validate/
  expiry/disabled/sliding/delete), bootstrap, rate limiting, CSRF, `requireAuth` helpers,
  identities, and the Google OAuth layer (`google-oauth` boundary with a mocked `openid-client`,
  `google-login` policy/resolution/session logic).
- `app/api/auth/auth-routes.test.ts` — route-level: login success/failure/rate-limit/no-enumeration,
  session introspection, logout invalidation + CSRF, change-password flow + CSRF, and 401-vs-delegate
  behavior of `withAuthProvider`.
- `app/api/auth/google/google-routes.test.ts` — full OAuth round trip (start → cookie → callback),
  disabled state, state/nonce/ID-token rejection paths, policy rejections, account linking, session
  issuance, audit events, and no-secret-leak checks.
- `components/auth/login-form.test.tsx` — conditional Google button visibility and generic error.

## Notes on the toolchain

- Next.js **16.3.1** with **Turbopack**; `params`/`searchParams` are Promises.
- **shadcn/ui** on `@base-ui/react`: dropdown items use `onClick` (not `onSelect`), and polymorphic
  composition uses the `render` prop instead of `asChild`.
- ESLint uses React Compiler-aware rules (purity, set-state-in-effect); data-fetching effects are
  written with the async-callback + `active` guard pattern to satisfy them.