# Docker Manager — Implementation Notes

## Goals & constraints

- **v1 is strictly read-only.** The UI shows "Read-only mode" and every mutating HTTP verb is
  rejected at the route layer with `405 METHOD_NOT_ALLOWED`.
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
| `GET /api/system`              | —                              | host + engine info                 |
| `GET /api/containers`          | —                              | enriched list (usage included)     |
| `GET /api/containers/:id`      | —                              | single container                  |
| `GET /api/containers/:id/logs` | `lines` 1–5000, `stream`, `timestamps` | demuxed log lines          |
| `GET /api/containers/:id/stats`| —                              | cached stats (3s TTL)              |
| `GET /api/images`              | —                              | enriched with container counts     |
| `GET /api/volumes`             | —                              | enriched with container names      |
| `GET /api/networks`            | —                              | —                                  |
| `GET /api/compose`             | —                              | `{ projects, standalone }`         |

Every route also exports `POST/PUT/PATCH/DELETE` returning `405`.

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
  port settings, log demux.
- `lib/docker/labels.test.ts` — Compose/aaPanel label parsing and source classification.
- `lib/docker/compose.test.ts` — project grouping and status computation.
- `lib/docker/mock-provider.test.ts` — mock provider invariants over the fixtures.
- `lib/api.test.ts` — API envelope and error mapping.

## Notes on the toolchain

- Next.js **16.3.1** with **Turbopack**; `params`/`searchParams` are Promises.
- **shadcn/ui** on `@base-ui/react`: dropdown items use `onClick` (not `onSelect`), and polymorphic
  composition uses the `render` prop instead of `asChild`.
- ESLint uses React Compiler-aware rules (purity, set-state-in-effect); data-fetching effects are
  written with the async-callback + `active` guard pattern to satisfy them.