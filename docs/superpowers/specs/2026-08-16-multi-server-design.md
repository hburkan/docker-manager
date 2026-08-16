# Docker Manager V3 — Multi-Server Architecture — Design Spec

- Date: 2026-08-16
- Branch: `feature/v3-multi-server` (cut from `feature/v2-authentication` @ `a81be1c`)
- Status: Approved (with clarifications: `mock_seed` internal-only; server-side legacy 307 redirects)

## 1. Objective

Allow one authenticated Docker Manager installation to monitor multiple Docker
Engines from the UI. The user selects a server and all existing read-only Docker
views operate against that engine.

**V3 remains read-only against Docker resources.** No Docker mutation endpoint
may be introduced; existing `405` method guards stay intact. Server
*configuration* records live in Docker Manager's own SQLite database — that is
not a Docker mutation.

## 2. Absolute rules

- No Docker mutations: start/stop/restart/kill/remove/exec/run/pull/push/build/
  prune/remove-image/remove-volume/remove-network/compose up/down/restart.
- Credentials never reach the browser, RSC props, client JS, API responses,
  logs, audit metadata, errors, or `ServerView`.
- No global/module-level credential or provider cache. Credentials are decrypted
  only to resolve the explicitly selected server, held in a request-scoped local
  variable, and garbage-collected afterwards.
- Only the requested `serverId` may be resolved/connected for a server-scoped
  request.
- Disabled servers fail **before** any Docker connection attempt.
- Server authorization happens **before** credential decryption.
- No SSH, background polling, per-server ACLs, credential-rotation UI, or
  connection caching in V3.
- All V3 development/testing stays local-only and read-only against Docker.

## 3. Scope decisions (approved)

- **Connection types:** `LOCAL_SOCKET` and `DOCKER_TLS` only. `LEGACY_TCP`
  exists solely for backward compatibility with the existing `DOCKER_HOST` env
  var and is **not** offered in the UI. SSH is architected-for but not
  implemented (dockerode `protocol:"ssh"` requires an OS SSH agent, not an
  inline key; a real SSH adapter needs a custom `ssh2` tunnel — deferred to V3.1).
- **Navigation:** URL-scoped routes `/servers/[serverId]/...`. The topbar
  selector navigates (`router.push`) between servers preserving the current
  section. Old URLs issue a **server-side** 307 redirect to the default server's
  scoped route.
- **Connection architecture:** Approach A — stateless factory,
  `DockerProviderFactory.create(server, decryptedCreds?)`, short-lived
  providers, no registry/cache.

## 4. Architecture

```
Browser
  └─ RSC pages  /servers/[serverId]/...        (legacy URLs 307→ default server)
        │  resolveServerForPage(db, serverId) → { serverView, provider }
        ▼
  src/lib/servers/   types.ts · repository.ts · credentials.ts · encryption.ts
                     service.ts · authorization.ts · bootstrap.ts
        ▼
  DockerProviderFactory.create(server, decryptedCreds?)   ← single resolution boundary
        ▼
  DockerProvider (existing interface — unchanged)   base-provider / mock-provider
        ▼
  connections/ (local-socket.ts · docker-tls.ts) → dockerode options → dockerode
```

- Routes and RSC pages only ever see `ServerView` (metadata DTO, no secrets)
  and the `DockerProvider` interface — never dockerode options, PEMs, socket
  paths, or SSH details.
- `DockerProvider` interface is preserved unchanged.
- `DockerEngineProvider` remains server-side only.
- The factory is the single seam an SSH adapter slots into later (V3.1/V4)
  without touching routes or UI business logic.

## 5. Data model — migration v3 `multi-server`

Additive, idempotent, versioned via `schema_migrations`. V2/V2.1 tables
(`users`, `sessions`, `user_identities`, `audit_logs`) are untouched.

### `docker_servers`

```
id              TEXT PRIMARY KEY
name            TEXT NOT NULL
description     TEXT
connection_type TEXT NOT NULL CHECK IN ('LOCAL_SOCKET','DOCKER_TLS','LEGACY_TCP')
provider_kind   TEXT NOT NULL DEFAULT 'docker' CHECK IN ('docker','mock')
socket_path     TEXT            -- LOCAL_SOCKET / mock
host            TEXT            -- DOCKER_TLS / LEGACY_TCP
port            INTEGER         -- DOCKER_TLS (default 2376) / LEGACY_TCP (default 2375)
tls_verify      INTEGER NOT NULL DEFAULT 1 CHECK IN (0,1)   -- TLS cert validation (default ON)
enabled         INTEGER NOT NULL DEFAULT 1 CHECK IN (0,1)
status          TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK IN
                ('UNKNOWN','ONLINE','OFFLINE','ERROR','DISABLED')
mock_seed       TEXT            -- demo/test dataset selector; INTERNAL ONLY
created_at      TEXT NOT NULL
updated_at      TEXT NOT NULL
last_checked_at TEXT
last_success_at TEXT
last_error      TEXT            -- sanitized short message only
```

Indexes: `idx_docker_servers_enabled (enabled)`, `idx_docker_servers_created (created_at)`.

### `docker_server_credentials`

```
server_id         TEXT PRIMARY KEY REFERENCES docker_servers(id) ON DELETE CASCADE
credential_type   TEXT NOT NULL        -- 'TLS_PEM' (future: 'SSH_KEY')
encrypted_payload TEXT NOT NULL
key_version       INTEGER NOT NULL DEFAULT 1
created_at        TEXT NOT NULL
updated_at        TEXT NOT NULL
```

One row per server. `DOCKER_TLS` payload = `{ ca?: string, cert: string, key: string }` (PEM strings).

### `mock_seed` policy

- Strictly internal/test-only.
- NEVER user-settable through the server management API.
- NEVER exposed in `ServerView`, UI, API responses, logs, or audit metadata.
- A real `DOCKER_TLS`/`LOCAL_SOCKET` server can never be switched to mock
  through API input (API ignores/forbids `providerKind`/`mockSeed`).
- Tests must prove: a real server cannot be switched to mock via API, and a
  mock seed cannot be smuggled in via API input.

## 6. Credential encryption

- Key: `DOCKER_MANAGER_CREDENTIAL_KEY` env. 32-byte key = `sha256(rawKey)`.
- **AES-256-GCM** (Node `crypto`), random 12-byte IV, auth tag.
- Envelope: `{ v: 1, keyVersion: 1, iv: b64, tag: b64, data: b64 }` (JSON string).
- Key missing when required → fail loudly with a clear sanitized error
  ("DOCKER_MANAGER_CREDENTIAL_KEY is not set"). Wrong key → GCM tag failure
  (throws; no plaintext leaked).
- `keyVersion` in the envelope enables future rotation; V3 uses version 1 only
  and documents the re-encryption procedure.
- Plaintext/ciphertext never logged.

## 7. Connection layer & provider factory

### `DockerConnectionConfig` (discriminated union)

```
{ kind: 'local-socket', socketPath: string }
{ kind: 'docker-tls',   host: string, port: number, ca?: string, cert: string,
  key: string, verifyTls: boolean }
{ kind: 'legacy-tcp',   host: string, port: number }
```

- `connections/local-socket.ts`: from server record →
  `{ kind:'local-socket', socketPath: server.socket_path || '/var/run/docker.sock' }`.
- `connections/docker-tls.ts`: from server record + decrypted creds → TLS
  config. Validates host/port and PEM well-formedness (`-----BEGIN …-----` /
  `-----END …-----`). `verifyTls` maps to dockerode `rejectUnauthorized`
  (default `true`).

### `DockerEngineProvider` constructor refactor

Add an options constructor; **empty options → existing env fallback**
(current behavior preserved exactly):

```
constructor(opts: DockerEngineOptions = {})
  DockerEngineOptions = { socketPath?, host?, port?, protocol?: 'http'|'https',
                          ca?, cert?, key?, rejectUnauthorized? }
```

`source` stays `"docker"`. Provider interface unchanged.

### `DockerProviderFactory.create(server, creds?)`

- `provider_kind === 'mock'` → `new MockDockerProvider({ seed: server.mock_seed })`.
- otherwise build `DockerConnectionConfig` from the server (+ decrypted creds)
  → `new DockerEngineProvider(dockerodeOptions)`.
- `MockDockerProvider` gains an optional `{ seed }` option; when provided it
  renders a deterministic distinct dataset (used only for dev/demo/tests).

## 8. Server domain (`src/lib/servers/`)

### `types.ts`

`ServerConnectionType`, `ServerStatus`, `ServerProviderKind`, `DockerServerRow`
(raw row), `ServerView` (DTO), `ServerCredentials` (decrypted), `DecryptedTlsCredentials`.

### `repository.ts`

Prepared-statement CRUD on `docker_servers`:
`listServers`, `getServer`, `createServer`, `updateServer`, `deleteServer`,
`setServerStatus(id, { status, checkedAt?, successAt?, error? })`,
`getDefaultServer` (first seeded/oldest enabled server, else null).

### `credentials.ts`

`saveCredentials(db, serverId, type, payload)`,
`getCredentials(db, serverId): { type, payload } | null`,
`deleteCredentials(db, serverId)`.

### `encryption.ts`

`encryptCredentialPayload(plain: unknown): string`,
`decryptCredentialPayload(envelope: string): unknown`,
`credentialKeyRequired()` (loud failure). Pure, testable.

### `service.ts`

- `listServerViews(db)`
- `createServer(db, input, { actor })` — validate, insert, encrypt+save creds, audit `SERVER_CREATED`.
- `updateServer(db, id, patch, { actor })` — credential semantics: `credentials: undefined` = keep; `credentials: null` = remove; `credentials: {…}` = replace. Audit `SERVER_UPDATED` (+ `SERVER_ENABLED`/`SERVER_DISABLED` when toggled).
- `deleteServer(db, id, { actor })` — audit `SERVER_DELETED`; cascade removes creds.
- `testConnection(db, config, { actor, ip? })` — read-only; see §10.
- `resolveServerProvider(db, serverId)` — the single server-scoped resolution path: fetch server → check enabled → (auth already done by caller) → decrypt creds → factory.create. Marks status `ONLINE`/`ERROR` + timestamps. Throws typed errors.
- `serverView(row)` — DTO builder; never includes secret material.

Validation rules:
- `name`: required, 1–80 chars.
- `connectionType`: one of `LOCAL_SOCKET`, `DOCKER_TLS` (API never accepts `LEGACY_TCP` for new servers — internal/bootstrap only).
- `LOCAL_SOCKET`: `socketPath` optional (default `/var/run/docker.sock`).
- `DOCKER_TLS`: `host` required, `port` 1–65535 default 2376, TLS creds required on create, PEM well-formed.
- `tlsVerify` default `true`; when `false` the UI must clearly mark the server as insecure.

### `authorization.ts`

`canManageServers(user) = user.role === 'admin'`. Data access = any authenticated
user, restricted to existing **enabled** servers. Server mutations + test →
admin only.

### `bootstrap.ts`

`ensureDefaultServer(db)`: if `docker_servers` is empty, seed `Local Docker`:
- `DOCKER_PROVIDER === 'docker'`:
  - `DOCKER_HOST` set → `LEGACY_TCP` (`host`, `port` from env) — insecure, backward compat only.
  - else → `LOCAL_SOCKET` with `DOCKER_SOCKET_PATH || '/var/run/docker.sock'`.
- else (`mock` default) → `LOCAL_SOCKET`, `provider_kind='mock'`.
Idempotent. Called at app boot (alongside admin bootstrap) — never inside `migrate()`.

## 9. Server API endpoints

```
GET    /api/servers            auth            → ServerView[]
POST   /api/servers            admin + CSRF    → ServerView
GET    /api/servers/:id        auth            → ServerView
PATCH  /api/servers/:id        admin + CSRF    → ServerView
DELETE /api/servers/:id        admin + CSRF    → { ok: true }
POST   /api/servers/:id/test   admin + CSRF    → ConnectionTestResult
```

- `ServerView` exposes only safe metadata: `id`, `name`, `description`,
  `connectionType`, `host`, `port`, `socketConfigured`, `tlsVerify`, `enabled`,
  `status`, timestamps, `lastCheckedAt`, `lastSuccessAt`, `lastError`
  (sanitized), and `credentialConfigured: boolean`. It **never** includes
  `provider_kind`, `mock_seed`, or any credential material.
- `ConnectionTestResult`: `{ ok: true, server: { id, name, status, dockerVersion, apiVersion, os, architecture } }` or `{ ok: false, error: <sanitized> }`.
- All mutations and test use `verifySameOrigin` (existing CSRF helper).
- Invalid body → 400; unknown server → 404; non-admin → 403; unauthenticated → 401; disabled server → rejected (test/`resolve` → sanitized error, no connection attempt).

## 10. Connection test

- `POST /api/servers/:id/test` (admin). Read-only: builds provider, calls
  `getSystemInfo()` (Docker `/info` + version). Never mutates the remote engine.
- Updates `status`/`last_checked_at`/`last_success_at`/`last_error` and audits
  `SERVER_CONNECTION_TESTED` / `SERVER_CONNECTION_FAILED`.
- Returns sanitized info only. Errors are category-only: TLS validation failure,
  connection refused, timeout, DNS failure, auth failure. No paths, no PEMs, no
  raw socket errors.

## 11. Server-aware Docker API + pages

### Read-only API (all GET, `withAuth`, non-GET → 405)

```
/api/servers/[serverId]/system
/api/servers/[serverId]/containers
/api/servers/[serverId]/containers/[containerId]
/api/servers/[serverId]/containers/[containerId]/logs
/api/servers/[serverId]/containers/[containerId]/stats
/api/servers/[serverId]/images
/api/servers/[serverId]/volumes
/api/servers/[serverId]/networks
/api/servers/[serverId]/compose
```

Flow: `requireAuth → resolveServerProvider(serverId) → provider call → ApiEnvelope`.

### Pages (RSC, async server components)

```
/servers/[serverId]                          dashboard
/servers/[serverId]/containers
/servers/[serverId]/containers/[containerId]
/servers/[serverId]/images
/servers/[serverId]/volumes
/servers/[serverId]/networks
/servers/[serverId]/compose
```

- Each page: `requirePageAuth → resolveServerForPage(db, serverId)` →
  `{ serverView, provider }` → provider calls → render. Server not found → 404;
  disabled → error state (no connection attempt).
- Container identity = `serverId + containerId` everywhere (never fetch a
  container by bare ID without resolving its server first).

### Legacy routes (backward compatibility)

- Legacy pages `/`, `/containers`, `/containers/[id]`, `/images`, `/volumes`,
  `/networks`, `/compose` issue a **server-side 307 redirect** to the default
  server's equivalent scoped route (e.g. `/servers/<defaultId>/containers`).
  - Default server resolved server-side via `getDefaultServer`.
  - No client-side redirect. No credentials/connection details in the redirect.
  - If no configured server exists, fall back to the existing legacy provider
    behavior (render via `getDockerProvider()` as today).
- Legacy API routes (`/api/system`, `/api/containers`, …) and
  `getDockerProvider()` remain unchanged.

## 12. UI

- **`ServerSelector`** (client) in Topbar: dropdown listing servers (name +
  status dot), navigates with `router.push` rewriting `/servers/[oldId]` →
  `/servers/[newId]` while preserving the section path. Server list passed from
  `(app)/layout` (server component) → `AppShell` → `Topbar` (no client fetch,
  no secrets).
- **`ServerStatusBadge`** — UNKNOWN/ONLINE/OFFLINE/ERROR/DISABLED.
- **`ServerManagementPage`** at `/settings/servers` (admin-only): table/cards of
  servers (name, type, status, enabled, last checked, actions Test/Edit/Disable/Delete),
  `+ Add Server`.
- **`ServerForm`** (client): connection-type tabs (LOCAL_SOCKET, DOCKER_TLS);
  secret fields never pre-filled — show `Configured` / `Replace`; `tlsVerify`
  checkbox default ON with a warning when turned OFF.
- **`ConnectionTestResult`** — success (Docker/API/OS/arch) or sanitized failure.
- `/settings` gains an admin "Docker Servers" entry.
- Page headers show server name + status badge from `resolveServerForPage`.
- Mobile remains usable (existing responsive shell reused).
- No redesign of the existing design system; reuse AppShell/Topbar/Sidebar/
  RefreshProvider/tables/cards/dialogs/toasts/error+loading states.

## 13. Status & audit

- Status updated on: connection test, and normal data-access success/failure
  (single cheap UPDATE per resolution). `last_error` stores a sanitized
  short message.
- New audit events (metadata = `{server_id, server_name, connection_type, result}`
  only): `SERVER_CREATED`, `SERVER_UPDATED`, `SERVER_ENABLED`, `SERVER_DISABLED`,
  `SERVER_DELETED`, `SERVER_CONNECTION_TESTED`, `SERVER_CONNECTION_FAILED`.

## 14. Backward compatibility

- V2/V2.1 users/sessions/identities/audit logs intact (migration additive).
- `DOCKER_PROVIDER=docker`, `DOCKER_SOCKET_PATH`, `DOCKER_HOST` keep working
  (seeded default + `getDockerProvider()` fallback + `LEGACY_TCP`).
- Bootstrap-created admin remains admin. No silent downgrades.
- Existing 405 method guards, CSRF, rate limiting, security headers intact.

## 15. Testing strategy

- **DB:** migration v3 idempotent + existing data intact; CRUD; delete cascades
  credentials; seeding idempotent.
- **Encryption:** round-trip; key missing → loud failure; wrong key → tag
  failure; envelope version.
- **Authorization:** admin vs viewer for mutations; 401 unauthenticated;
  disabled user rejected; disabled server rejected before connection.
- **Server API:** list/create/update/delete/test; validation 400; unknown 404;
  non-admin 403; CSRF 403; 405 guards; **secret omission** (no PEM/key in any
  response); **real server cannot be switched to mock via API**; `mock_seed`
  cannot be smuggled via API.
- **Factory:** local-socket config; TLS config (ca/cert/key, verifyTls default
  on); mock seed datasets; invalid config → sanitized error; connection failure
  → sanitized error.
- **Multi-server isolation:** two mock servers (seeds A/B, distinct data);
  selecting A never shows B's data and vice-versa; same container ID on both
  resolves independently via `serverId+containerId`; wrong server ID → 404;
  disabled → rejected; offline → sanitized.
- **Security:** no credential leakage in API/SSR/audit/errors; CSRF; headers;
  no global cache (assert factory is stateless).
- **Regression:** all existing V1/V2/V2.1 tests pass unchanged (0 regressions).

## 16. Performance (V3 baseline)

- Only the selected server is resolved/connected per request.
- No polling, no N+1 connection tests, no decrypting of non-selected servers.
- Provider is stateless and short-lived; status update is one local UPDATE.
- If profiling later shows a need, a per-server connection/credential TTL cache
  is a separate V3.1 item.

## 17. Out of scope (V3.1+ candidates)

SSH adapter, per-server user ACLs, connection/credential TTL cache, credential
key-rotation UI, background status polling, server grouping/ordering UX,
`DOCKER_TLS` insecure-mode refinement beyond the explicit opt-out flag.

## 18. Security guarantees to preserve

Password login, Google OAuth/OIDC, sessions (`dm_session`), CSRF, rate limiting,
audit logging, security headers, read-only Docker, sanitized error handling —
all must keep passing their existing tests.

## 19. Definition of done (V3)

- Existing V1/V2/V2.1 functionality, auth, and Google OAuth still work.
- Migration v3 passes; multiple servers configurable; credentials encrypted at
  rest; credentials never reach the browser.
- Server authorization (ADMIN/VIEWER) works; disabled servers rejected before
  connection; server authorization precedes credential decryption.
- Local Docker works; multi-server isolation works (A ≠ B, same container ID
  resolves via serverId+containerId).
- Dashboard/containers/images/volumes/networks/compose/logs/stats server-aware.
- Connection test works and is read-only.
- Offline servers handled safely; errors sanitized; audit + CSRF + rate limit +
  headers intact; Docker mutations impossible.
- No secret leakage; no remote access; no Docker resource modification.
- `npm run lint`, `npm run test` (0 regressions), `npm run build`,
  `git diff --check` all pass.
- No commit, no push, no PR (branch `feature/v3-multi-server`, changes left
  uncommitted for review).