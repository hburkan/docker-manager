# Docker Manager

A modern, self-hosted dashboard for managing Docker containers and Compose projects on a VPS.
Read-only — everything is inspectable, nothing is mutated.

Built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS v4**, **shadcn/ui**
(based on `@base-ui/react`), **dockerode**, and **SQLite** (`better-sqlite3`).

## Features

- **Authentication** — session-cookie sign-in (`HttpOnly`, `SameSite=Strict`), first-boot admin
  bootstrap from environment variables, role-based access (`admin` / `viewer`), login rate limiting,
  CSRF origin checks, a change-password flow, and an audit log.
- **Dashboard** — host overview, resource facts, container health summary, and an applications table.
- **Containers** — list with search / status filter / sorting, and a per-container detail page with:
  Overview, Stats (live CPU/memory/network), Logs (stdout/stderr, live tail), Environment, Mounts,
  Ports, Networks, Labels, and Compose metadata tabs.
- **Compose projects** — group containers by project with per-service status; standalone containers
  listed separately.
- **Images / Volumes / Networks** — searchable, sortable tables with usage information.
- **Mock provider** — a realistic demo dataset (vaultwarden, n8n, billionmail ×7, strapi, turkuaz,
  uptime-kuma, beszel, postgres, …) so the app runs safely anywhere, with no Docker daemon needed.
- **Real provider** — read-only access to a live Docker Engine over its Unix socket (or TCP).
- **Multi-server (V3)** — monitor several Docker Engines from one installation: local sockets and
  remote TLS engines, with a server selector in the top bar and TLS client credentials encrypted at
  rest. See `docs/MULTI-SERVER.md`.
- **Dark-first theme** with light mode support, keyboard-friendly tables, and responsive mobile cards.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000. The app starts with the **mock** provider — no Docker required.

## Configuration

Copy `.env.example` to `.env.local` and adjust:

| Variable                     | Default                | Purpose                                              |
| ---------------------------- | ---------------------- | ---------------------------------------------------- |
| `DOCKER_PROVIDER`            | `mock`                 | `mock` for demo data or `docker` for a real engine. |
| `DOCKER_SOCKET_PATH`         | `/var/run/docker.sock` | Unix socket when `DOCKER_PROVIDER=docker`.            |
| `DOCKER_HOST`                | —                      | Optional TCP host when using a remote daemon.         |
| `DOCKER_PORT`                | —                      | Optional TCP port when using a remote daemon.         |
| `DOCKER_MANAGER_ADMIN_EMAIL` | — *(required)*         | First-boot admin email (required on an empty database). |
| `DOCKER_MANAGER_ADMIN_PASSWORD` | — *(required)*      | First-boot admin password (12+ characters).           |
| `SESSION_TTL_HOURS`          | `24`                   | Session lifetime in hours.                            |
| `SESSION_COOKIE_NAME`        | `dm_session`           | Session cookie name.                                  |
| `DATABASE_PATH`              | `data/docker-manager.db` | SQLite file for users, sessions, and the audit log. |
| `LOGIN_MAX_ATTEMPTS`         | `5`                    | Failed logins allowed before a lockout.               |
| `LOGIN_RATE_WINDOW_MS`       | `900000`               | Rate-limit window (15 min).                           |
| `LOGIN_LOCKOUT_MS`           | `900000`               | Lockout duration (15 min).                            |
| `DOCKER_MANAGER_CREDENTIAL_KEY` | — *(required for TLS)* | Encrypts remote Docker server credentials at rest (V3). |

> **Safety:** `DOCKER_PROVIDER` defaults to `mock`, so the app is always runnable and never
> accidentally touches a live daemon. When pointing at a real engine, the provider is strictly
> read-only: it never starts, stops, removes, or modifies anything.

### Multi-server (V3)

Docker Engines are managed under **Settings → Docker Servers** (admin only). Each server is either a
local Unix socket or a remote Docker TLS endpoint. Pages live under `/servers/[serverId]/…` and a
selector in the top bar switches between engines. Remote TLS client credentials are encrypted at
rest with `DOCKER_MANAGER_CREDENTIAL_KEY` (AES-256-GCM) and never reach the browser. The first
server is auto-seeded from the classic `DOCKER_PROVIDER` / `DOCKER_HOST` / `DOCKER_SOCKET_PATH`
environment variables. Full details: [`docs/MULTI-SERVER.md`](docs/MULTI-SERVER.md).

### First-boot admin

On an empty database the app **requires** `DOCKER_MANAGER_ADMIN_EMAIL` and
`DOCKER_MANAGER_ADMIN_PASSWORD`; logins fail with a generic error until they are set. They are
honored **only** on first boot — an existing admin account is never overwritten, and the password is
stored as an **Argon2id** hash. The SQLite database lives at `DATABASE_PATH` (default
`data/docker-manager.db`, git-ignored); back it up to preserve accounts and sessions.

## Scripts

```bash
npm run dev        # development server
npm run build      # production build
npm run start      # start the production build
npm run lint       # ESLint (React Compiler-aware rules)
npm run test       # Vitest unit tests
```

## Security notes

> **Docker socket access is high privilege.** The Docker socket (default `/var/run/docker.sock`)
> effectively grants near-root control of the host. Treat this application accordingly.

- **Authentication is mandatory in V2.** Every page and API route requires a valid session cookie.
  Without one, API routes return `401` JSON and pages redirect to `/login`. Session tokens are stored
  as SHA-256 hashes; passwords as Argon2id hashes; neither ever reaches the client or logs.
- **Session cookies** are `HttpOnly`, `SameSite=Strict`, `Path=/`, and `Secure` in production.
  Logout and password changes delete sessions server-side. Sessions slide (extend) while actively
  used and expire after `SESSION_TTL_HOURS`.
- **CSRF protection** uses `SameSite=Strict` plus an origin/referer check on state-changing routes.
- **Login rate limiting** locks an IP+email combination after `LOGIN_MAX_ATTEMPTS` failures.
  Login errors are intentionally generic (`Invalid email or password.`) so account existence cannot
  be probed, and the auth UI never reveals whether an email is registered.
- The Docker socket is only ever accessed server-side (via dockerode); it is never exposed to the
  browser, and no socket path or daemon address is ever sent to the client.
- All data routes are GET-only. Every mutation verb returns `405 METHOD_NOT_ALLOWED`; the app
  implements no start/stop/restart/remove/create/pull/prune operations at any layer.
- Container ids are validated with `/^[a-fA-F0-9]{4,64}$/` (`src/lib/docker/validate.ts`); log line
  counts are clamped to 1–5000; the logs endpoint never streams or follows output.
- **No shell command execution anywhere** — Docker is only reached through dockerode; user input is
  never interpolated into shell commands (nothing to inject into).
- **Secret redaction:** container `env`, `labels`, and `command` values are passed through a reusable
  redaction layer (`src/lib/docker/redact.ts`) at the normalization boundary, before anything leaves
  the server. Variables whose names match patterns such as `PASSWORD`, `PASS`, `SECRET`, `TOKEN`,
  `API_KEY`, `PRIVATE_KEY`, `ACCESS_KEY`, `AUTH`, `CREDENTIAL`, `DATABASE_URL`, `_KEY`, or `KEYS`
  are shown as `********`. Non-sensitive values pass through unchanged.
- **Errors are sanitized:** API error `detail` has the Docker socket path and configured
  `DOCKER_HOST`/`DOCKER_PORT` redacted and is truncated, so no infrastructure details leak to the
  client.
- **Security headers** (`X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`,
  `Permissions-Policy`, `X-DNS-Prefetch-Control`) are set on every response and `X-Powered-By` is
  disabled.
- Container **logs are not redacted** — they may contain tokens, passwords, or other secrets. Only
  view logs you trust, and treat them as confidential.

## Production deployment

Recommended posture:

- Run behind a reverse proxy that enforces **HTTPS**. TLS is what makes the `Secure` session cookie
  meaningful; without it the cookie is still valid over plain HTTP.
- Add a **CSP** at the reverse proxy or via middleware with a per-request nonce (the app self-hosts
  its fonts and has no external scripts; a `default-src 'self'` CSP works).
- Apply **rate limiting** at the proxy for `/api/*` (the UI polls `/api/system` every 30s and
  stats/logs every 5s when live, so allow headroom).
- Keep `DOCKER_PROVIDER=docker` and the socket mount server-side only; never proxy the Docker socket
  or expose a Docker API port to the network. Prefer the Unix socket over plain TCP (`DOCKER_HOST`),
  and never enable Docker's unauthenticated TCP daemon on a public interface.
- See [docs/AUTH-OPERATIONS.md](docs/AUTH-OPERATIONS.md) for daily operations, backups, and
  troubleshooting the authentication layer.

## Project structure

```
src/
  app/                  # App Router pages + API routes
    (app)/              # authenticated pages (dashboard, containers, images, volumes, networks, compose, settings)
    (auth)/login/       # sign-in page
    api/                # JSON API (system, containers, logs, stats, images, volumes, networks, compose)
      auth/             # auth endpoints: login, logout, session, change-password
  proxy.ts              # Next 16 proxy: optimistic redirect of unauthenticated page requests to /login
  components/
    docker/             # shared UI: tables, badges, log viewer, stats, states
    containers/ images/ volumes/ networks/ compose/ dashboard/
    auth/               # login form, change-password form
    layout/             # sidebar, topbar, app shell, user menu
  hooks/                # refresh, polling, relative time, data-table state, use-session
  lib/
    docker/             # provider interface, mock + dockerode implementations, normalizers, compose grouping
    auth/               # config, password, tokens, users, sessions, csrf, rate-limit, bootstrap, require, api
    db/                 # SQLite open/migrate/getAppDb (users, sessions, audit_logs)
    api.ts api-client.ts format.ts
```

See [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md) for design decisions and data-flow details,
and [docs/AUTH-OPERATIONS.md](docs/AUTH-OPERATIONS.md) for operating the authentication layer.

## License

Private/internal project.