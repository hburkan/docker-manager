# Docker Manager

A modern, self-hosted dashboard for managing Docker containers and Compose projects on a VPS.
Read-only in v1 — everything is inspectable, nothing is mutated.

Built with **Next.js 16 (App Router)**, **TypeScript**, **Tailwind CSS v4**, **shadcn/ui**
(based on `@base-ui/react`), and **dockerode**.

## Features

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
- **Dark-first theme** with light mode support, keyboard-friendly tables, and responsive mobile cards.

## Quick start

```bash
npm install
npm run dev
```

Open http://localhost:3000. The app starts with the **mock** provider — no Docker required.

## Configuration

Copy `.env.example` to `.env.local` and adjust:

| Variable             | Default               | Purpose                                              |
| -------------------- | --------------------- | ---------------------------------------------------- |
| `DOCKER_PROVIDER`    | `mock`                | `mock` for demo data or `docker` for a real engine. |
| `DOCKER_SOCKET_PATH` | `/var/run/docker.sock`| Unix socket when `DOCKER_PROVIDER=docker`.            |
| `DOCKER_HOST`        | —                     | Optional TCP host when using a remote daemon.         |
| `DOCKER_PORT`        | —                     | Optional TCP port when using a remote daemon.         |

> **Safety:** `DOCKER_PROVIDER` defaults to `mock`, so the app is always runnable and never
> accidentally touches a live daemon. When pointing at a real engine, the provider is strictly
> read-only: it never starts, stops, removes, or modifies anything.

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

- The Docker socket is only ever accessed server-side (via dockerode); it is never exposed to the
  browser, and no socket path or daemon address is ever sent to the client.
- All API routes are GET-only. Every mutation verb returns `405 METHOD_NOT_ALLOWED`; V1 implements
  no start/stop/restart/remove/create/pull/prune operations at any layer.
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

## Authentication and production deployment

> **Do not expose Docker Manager directly to the public Internet without authentication.**
> The Docker socket grants near-root host access. V1 has **no authentication**, so anyone who can
> reach the app can read container inventories, logs, environment variable names, and stats.

Recommended production posture:

- Run behind a reverse proxy that enforces **HTTPS** and a **WAF/basic-auth or the V2 auth layer**.
- Add a **CSP** at the reverse proxy or via Next.js middleware with a per-request nonce (the app
  itself self-hosts its fonts and has no external scripts; a `default-src 'self'` CSP works).
- Apply **rate limiting** at the proxy for `/api/*` (the UI polls `/api/system` every 30s and
  stats/logs every 5s when live, so allow headroom).
- Keep `DOCKER_PROVIDER=docker` and the socket mount server-side only; never proxy the Docker socket
  or expose a Docker API port to the network. Prefer the Unix socket over plain TCP (`DOCKER_HOST`),
  and never enable Docker's unauthenticated TCP daemon on a public interface.
- **V2 plan:** authentication (session cookies with `SameSite=Strict`, CSRF tokens, e.g. NextAuth or
  a JWT-session cookie), an optional admin "reveal" toggle for redacted secrets, per-endpoint
  authorization, and request rate limiting. Do not rely on the read-only design alone for safety.

## Project structure

```
src/
  app/                  # App Router pages + API routes
    api/                # GET-only JSON API (system, containers, logs, stats, images, volumes, networks, compose)
    containers/         # containers list + [id] detail
    images/ volumes/ networks/ compose/
  components/
    docker/             # shared UI: tables, badges, log viewer, stats, states
    containers/ images/ volumes/ networks/ compose/ dashboard/
    layout/             # sidebar, topbar, app shell
  hooks/                # refresh, polling, relative time, data-table state
  lib/
    docker/             # provider interface, mock + dockerode implementations, normalizers, compose grouping
    api.ts api-client.ts format.ts
```

See [docs/IMPLEMENTATION.md](docs/IMPLEMENTATION.md) for design decisions and data-flow details.

## License

Private/internal project.