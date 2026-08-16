# Docker Manager — Multi-Server Operations (V3)

Operations and design guide for the V3 multi-server layer. This lets one authenticated
installation monitor multiple Docker Engines from the UI — including remote engines over
**TLS** and local engines over the **Unix socket** — with credentials encrypted at rest.

See `docs/IMPLEMENTATION.md` for the overall design and `docs/AUTH-OPERATIONS.md` for the
authentication layer (V2).

## Architecture

```
Browser / RSC pages
      │  serverId in URL: /servers/[serverId]/…
      ▼
Server-scoped pages + API routes (/api/servers/[serverId]/…)
      │
      ▼
resolveServerProvider(db, config, serverId)          ← service layer
      │  authorize → load row → enabled? → decrypt creds (TLS only)
      ▼
DockerProviderFactory.create(row, decryptedCreds)     ← single connection boundary
      │
      ├─ DockerEngineProvider   (LOCAL_SOCKET, DOCKER_TLS)
      └─ MockDockerProvider     (provider_kind = "mock", local dev/test only)
```

- **One stateless boundary.** `DockerProviderFactory.create()` builds a provider from a stored
  server row (plus decrypted credentials for TLS). There is no global provider cache and no
  module-level credential storage.
- **Request scoped.** Only the explicitly requested `serverId` is resolved for a server-scoped
  request. Credentials are decrypted into a local variable and garbage-collected afterwards.
- **Legacy URLs** (`/containers`, `/images`, `/volumes`, `/networks`, `/compose`) 307-redirect
  server-side to the default server's scoped route (`/servers/[defaultId]/…`). If no server row
  exists yet, the legacy fallback provider is used, preserving V1/V2 behaviour.

## Connection types

| Type           | Where offered | Transport                    | Notes                                                       |
| -------------- | ------------- | ---------------------------- | ----------------------------------------------------------- |
| `LOCAL_SOCKET` | UI, env auto-seed | Unix socket (`/var/run/docker.sock`) | Local daemon; no credentials.                         |
| `DOCKER_TLS`   | UI            | HTTPS to `host:port` (default 2376) | Client cert + key (PEM), optional CA; TLS verify on by default. |
| `LEGACY_TCP`   | auto-seed only | Plain TCP (`DOCKER_HOST`/`DOCKER_PORT`) | **Backward-compat only, insecure** — not offered in the UI. |

`DOCKER_PROVIDER=mock` auto-seeds a `provider_kind = "mock"` LOCAL_SOCKET row. `DOCKER_PROVIDER=docker`
auto-seeds a real LOCAL_SOCKET row (or a LEGACY_TCP row when `DOCKER_HOST` is set). Auto-seed runs
only when the `docker_servers` table is empty.

## TLS configuration

- Certificate verification is **enabled by default** (`tls_verify = 1`).
- Disabling it is an explicit, per-server opt-out: the Settings UI shows a warning banner
  (*"Insecure: TLS certificate verification is disabled."*) whenever it is off.
- Credentials are stored as PEM text (CA optional, client cert and client key required) and are
  validated on save (`isValidPem`). They never leave the server side once stored.

## Credential encryption

Credentials are stored encrypted at rest in `docker_server_credentials`:

- **Algorithm:** AES-256-GCM (random 12-byte IV, auth tag included in the envelope).
- **Key derivation:** SHA-256 of `DOCKER_MANAGER_CREDENTIAL_KEY` (any strong secret works).
- **Envelope versioning:** every payload carries `{ v: 1, keyVersion: 1, iv, tag, data }` so the
  scheme can be migrated without data loss. Unsupported versions are rejected on decrypt.
- **Boundary:** encryption/decryption live only in server-side code (`src/lib/servers/`). The raw
  key, the PEM values, and the envelope never reach `ServerView`, RSC props, the browser, API
  responses, logs, audit metadata, or error messages.

### Rotating the credential key

1. Stop the app and back up `DATABASE_PATH`.
2. Set the new `DOCKER_MANAGER_CREDENTIAL_KEY` (or leave it set to the same value to re-wrap only).
3. Re-encrypt every existing TLS server's credentials with the new key (re-`saveCredentialBlob`
   after re-decrypting — e.g. a one-off script using the service helpers, or re-enter the PEMs via
   the Settings UI for a small number of servers).
4. Restart and verify a `Test connection` for each server.

> The envelope `keyVersion` field is reserved for future automatic key rotation; today it is `1`.
> A wrong/missing key fails closed with `CREDENTIAL_KEY_MISSING` / a decryption error rather than
> serving plaintext.

## Roles & authorization

| Role     | Can view servers | Can manage (create/update/delete) | Can test connection |
| -------- | ---------------- | --------------------------------- | ------------------- |
| `admin`  | ✓                | ✓                                 | ✓                   |
| `viewer` | ✓                | ✗                                 | ✗                   |

- **Authorization runs before credential decryption** in every server-scoped path
  (`requireAdmin` / `requirePageAuth` first, `resolveServerProvider` after).
- **Disabled servers fail before any Docker connection** (`SERVER_DISABLED`), and cannot be
  switched on through a UI bypass.
- Server management mutations (`POST/PATCH/DELETE /api/servers…`) require an admin session **and**
  a same-origin CSRF check.

## Read-only guarantee

V3 remains read-only against Docker resources:

- No Docker mutation endpoint exists: no start/stop/restart/remove/exec/run/pull/push/build/
  prune/image-remove/volume-remove/network-remove/compose up|down. Existing `405` method guards on
  the legacy and scoped data routes are preserved.
- The only new POST endpoints are `POST /api/servers` (writes a DB row) and
  `POST /api/servers/:id/test` (read-only `docker version`/`info`).
- `testConnection` never changes Docker resources; it only establishes connectivity and inspects
  basic daemon information.

## Troubleshooting

| Symptom                                  | Meaning / fix                                                              |
| ---------------------------------------- | -------------------------------------------------------------------------- |
| `CREDENTIAL_KEY_MISSING`                 | `DOCKER_MANAGER_CREDENTIAL_KEY` is unset but TLS servers are configured. Set it and restart. |
| `SERVER_DISABLED`                        | The server row is disabled. Re-enable it from Settings → Docker Servers.   |
| `SERVER_CREDENTIALS_REQUIRED`            | TLS server has no stored credentials. Enter PEM values via the Settings UI. |
| Server shows `OFFLINE`/`ERROR`           | Last status is shown in the UI; the stored error is sanitized (no PEMs, no socket paths, no host strings). |
| Connection test fails on a TLS server    | Check host/port reachability, PEM validity, and that the CA matches the daemon cert. |

## Security recommendations

- Always set a strong `DOCKER_MANAGER_CREDENTIAL_KEY` in production — otherwise TLS server
  credentials cannot be stored at all (create/enable fails closed).
- Keep `tlsVerify` on for remote daemons. The insecure opt-out exists only for test labs and is
  clearly labelled in the UI.
- Prefer `LOCAL_SOCKET` for a daemon on the same host.
- Limit `viewer` accounts to installations where read-only monitoring is acceptable.
- Back up `DATABASE_PATH` — it holds the server config and (encrypted) credentials. The key itself
  must be backed up separately (it is not stored in the database).

## Out of scope for V3

SSH transport, background polling, per-server access control lists, credential-rotation UI, and
connection caching are intentionally not implemented in V3.
