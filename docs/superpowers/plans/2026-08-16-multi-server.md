# Docker Manager V3 — Multi-Server Architecture — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let one authenticated Docker Manager installation monitor multiple Docker Engines (LOCAL_SOCKET + DOCKER_TLS) from the UI via server-scoped routes, with encrypted-at-rest credentials and zero Docker mutations.

**Architecture:** A stateless `DockerProviderFactory.create(server, decryptedCreds?)` is the single connection-resolution boundary. Server config lives in SQLite (`docker_servers` + `docker_server_credentials`, migration v3); credentials are AES-256-GCM encrypted with a key derived from `DOCKER_MANAGER_CREDENTIAL_KEY`. Pages move under `/servers/[serverId]/...`; legacy URLs 307-redirect server-side to the default server. Provider interface, auth, sessions, Google OAuth, CSRF, rate limiting, headers all unchanged.

**Tech Stack:** Next.js 16 (App Router RSC), better-sqlite3, dockerode, Node `crypto` (AES-256-GCM), Vitest, existing UI kit (`@base-ui/react`, shadcn-style).

## Global Constraints

- **Read-only, always.** No Docker mutation endpoint. Existing POST/PUT/PATCH/DELETE on V1 data routes keep returning 405. The only new POSTs are `POST /api/servers` (DB record) and `POST /api/servers/:id/test` (read-only `docker version`/`info`).
- **No remote access.** Development/tests are local-only (localhost + mock). Never SSH/TCP to any real remote engine.
- **No commits/push/PR.** All work stays uncommitted on `feature/v3-multi-server` (cut from `feature/v2-authentication`); leave for manual review.
- **Credentials never cross** into RSC props, browser JS, API responses, logs, audit metadata, errors, or `ServerView`. Never log plaintext/ciphertext/PEMs.
- **No global credential/provider cache.** Decrypt only the explicitly selected server; hold in a request-scoped variable.
- **Disabled servers fail before any connection.** **Authorization precedes decryption.**
- **Only the requested `serverId` is resolved/connected** in a server-scoped request.
- **`mock_seed` is internal/test-only**: never settable via API, never in `ServerView`/UI/logs/audit. A real server can never be switched to mock via API input.
- **TLS cert verification is on by default** (`tls_verify = 1`); insecure is an explicit opt-out clearly marked in the UI.
- **V1/V2/V2.1 behavior preserved**: `DOCKER_PROVIDER=docker`, `DOCKER_SOCKET_PATH`, `DOCKER_HOST`, `getDockerProvider()`, and all existing tests continue to pass.
- **Next.js conventions**: consult `node_modules/next/dist/docs/` for this Next version before writing Next code; `params`/`searchParams` are Promises; pages are async server components (existing code already follows this).
- **No new frameworks**, no DB/auth/provider replacement, no second auth system or DB abstraction. Small composable modules only.

## File Structure

New (implementation):
- `src/lib/docker/connections/types.ts` — `DockerConnectionConfig` union + `DockerEngineOptions`
- `src/lib/docker/connections/local-socket.ts` — socket config builder
- `src/lib/docker/connections/docker-tls.ts` — TLS config builder + PEM validation
- `src/lib/docker/provider-factory.ts` — `DockerProviderFactory.create`
- `src/lib/servers/types.ts` — domain types, `DockerServerRow`, `ServerView`, decrypted creds
- `src/lib/servers/errors.ts` — `ServerError` + typed constructors
- `src/lib/servers/encryption.ts` — AES-256-GCM envelope
- `src/lib/servers/credentials.ts` — encrypted-blob storage
- `src/lib/servers/repository.ts` — `docker_servers` CRUD
- `src/lib/servers/authorization.ts` — role gate
- `src/lib/servers/service.ts` — orchestration (create/update/delete/test/resolve/serverView)
- `src/lib/servers/bootstrap.ts` — `ensureDefaultServer`
- `src/app/api/servers/route.ts` — GET list, POST create
- `src/app/api/servers/[id]/route.ts` — GET, PATCH, DELETE
- `src/app/api/servers/[id]/test/route.ts` — POST test
- `src/app/api/servers/[serverId]/{system,containers,containers/[containerId],containers/[containerId]/logs,containers/[containerId]/stats,images,volumes,networks,compose}/route.ts` — read-only scoped Docker API
- `src/app/(app)/servers/[serverId]/{page,containers,containers/[containerId],images,volumes,networks,compose}` — scoped RSC pages
- `src/app/(app)/settings/servers/page.tsx` — admin server management
- `src/components/servers/{server-selector,server-status-badge,server-management,server-form,connection-test-result}.tsx`

New (tests):
- `src/lib/docker/connections/{local-socket,docker-tls}.test.ts`
- `src/lib/docker/provider-factory.test.ts`
- `src/lib/servers/{encryption,credentials,repository,service,bootstrap,authorization}.test.ts`
- `src/app/api/servers/servers-routes.test.ts`
- `src/app/api/servers/[serverId]/server-data-routes.test.ts`

Modified:
- `src/lib/db/index.ts` (migration v3), `src/lib/auth/audit.ts` (events), `src/lib/auth/config.ts` (`credentialKey`), `src/lib/docker/docker-provider.ts` (options ctor), `src/lib/docker/mock-provider.ts` (+seed), `src/lib/docker/mock-data.ts` (seed datasets)
- Legacy pages → 307 redirects; `src/app/api/auth/login/route.ts` (+ensureDefaultServer); `src/app/(app)/layout.tsx` (+server list + bootstrap)
- `src/components/layout/{app-shell,topbar,sidebar-content}.tsx`; `src/hooks/use-system-info.ts`; `src/components/containers/container-detail.tsx`; `src/components/docker/{log-viewer,stats-view}.tsx`
- `.env.example`, `README.md`, `docs/IMPLEMENTATION.md`, `docs/AUTH-OPERATIONS.md`, `docs/MULTI-SERVER.md` (new)

---

### Task 1: Migration v3 — `docker_servers` + `docker_server_credentials`

**Files:**
- Modify: `src/lib/db/index.ts`
- Test: `src/lib/db/db.test.ts`

**Interfaces:**
- Produces: `MIGRATIONS` gains entry `{ id: 3, name: "multi-server", up: string }`. Tables `docker_servers` and `docker_server_credentials` with columns exactly as the SQL below.

- [ ] **Step 1: Write failing test additions to `db.test.ts`**

```ts
it("applies migration v3 with multi-server tables", () => {
  const db = openDatabase(":memory:");
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all()
    .map((r: { name: string }) => r.name);
  expect(tables).toContain("docker_servers");
  expect(tables).toContain("docker_server_credentials");
  const cols = db
    .prepare("PRAGMA table_info(docker_servers)")
    .all()
    .map((c: { name: string }) => c.name);
  for (const c of [
    "id", "name", "description", "connection_type", "provider_kind",
    "socket_path", "host", "port", "tls_verify", "enabled", "status",
    "mock_seed", "created_at", "updated_at", "last_checked_at",
    "last_success_at", "last_error",
  ]) expect(cols).toContain(c);
  expect(db.prepare("SELECT COUNT(*) AS c FROM schema_migrations").get()).toEqual({ c: 3 });
  db.close();
});

it("migration v3 is idempotent and preserves existing data", () => {
  const db = openDatabase(":memory:");
  db.prepare("INSERT INTO users (id,email,password_hash,role,created_at,updated_at) VALUES ('u1','a@b.c','h','admin','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')").run();
  db.prepare("INSERT INTO docker_servers (id,name,connection_type,provider_kind,enabled,status,created_at,updated_at) VALUES ('s1','Local','LOCAL_SOCKET','mock',1,'UNKNOWN','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')").run();
  migrate(db); // second run: no-op, no error
  expect(db.prepare("SELECT COUNT(*) AS c FROM users").get()).toEqual({ c: 1 });
  expect(db.prepare("SELECT COUNT(*) AS c FROM docker_servers").get()).toEqual({ c: 1 });
  db.close();
});
```

- [ ] **Step 2: Run test — expect FAIL (tables missing)**

Run: `npx vitest run src/lib/db/db.test.ts`
Expected: FAIL on "applies migration v3 with multi-server tables".

- [ ] **Step 3: Add migration v3**

Append to the `MIGRATIONS` array in `src/lib/db/index.ts`:

```ts
  {
    id: 3,
    name: "multi-server",
    up: `
      CREATE TABLE IF NOT EXISTS docker_servers (
        id              TEXT PRIMARY KEY,
        name            TEXT NOT NULL,
        description     TEXT,
        connection_type TEXT NOT NULL CHECK (connection_type IN ('LOCAL_SOCKET','DOCKER_TLS','LEGACY_TCP')),
        provider_kind   TEXT NOT NULL DEFAULT 'docker' CHECK (provider_kind IN ('docker','mock')),
        socket_path     TEXT,
        host            TEXT,
        port            INTEGER,
        tls_verify      INTEGER NOT NULL DEFAULT 1 CHECK (tls_verify IN (0,1)),
        enabled         INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
        status          TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (status IN ('UNKNOWN','ONLINE','OFFLINE','ERROR','DISABLED')),
        mock_seed       TEXT,
        created_at      TEXT NOT NULL,
        updated_at      TEXT NOT NULL,
        last_checked_at TEXT,
        last_success_at TEXT,
        last_error      TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_docker_servers_enabled ON docker_servers(enabled);
      CREATE INDEX IF NOT EXISTS idx_docker_servers_created ON docker_servers(created_at);

      CREATE TABLE IF NOT EXISTS docker_server_credentials (
        server_id         TEXT PRIMARY KEY REFERENCES docker_servers(id) ON DELETE CASCADE,
        credential_type   TEXT NOT NULL,
        encrypted_payload TEXT NOT NULL,
        key_version       INTEGER NOT NULL DEFAULT 1,
        created_at        TEXT NOT NULL,
        updated_at        TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_credentials_server ON docker_server_credentials(server_id);
    `,
  },
```

- [ ] **Step 4: Run test — expect PASS**

Run: `npx vitest run src/lib/db/db.test.ts`
Expected: PASS (all migration tests).

- [ ] **Step 5: Commit — SKIPPED (V3 rule: no commits).** Continue to next task.

---

### Task 2: Server domain types + errors

**Files:**
- Create: `src/lib/servers/types.ts`, `src/lib/servers/errors.ts`

**Interfaces:**
- Produces (used by every later task):
```ts
export type ServerConnectionType = "LOCAL_SOCKET" | "DOCKER_TLS" | "LEGACY_TCP";
export type ServerProviderKind = "docker" | "mock";
export type ServerStatus = "UNKNOWN" | "ONLINE" | "OFFLINE" | "ERROR" | "DISABLED";
export interface DockerServerRow { /* all snake_case columns from Task 1 */ }
export interface ServerView { id; name; description; connectionType; socketConfigured; host; port; tlsVerify; enabled; status; credentialConfigured; createdAt; updatedAt; lastCheckedAt; lastSuccessAt; lastError }
export interface DecryptedTlsCredentials { ca?: string; cert: string; key: string }
export interface ServerCredentialInput { ca?: string; cert: string; key: string }
export interface ServerCreateInput { name; description?; connectionType: "LOCAL_SOCKET"|"DOCKER_TLS"; socketPath?; host?; port?; tlsVerify?; enabled?; credentials?: ServerCredentialInput | null }
export type ServerUpdateInput = Omit<ServerCreateInput,"credentials"> & { credentials?: ServerCredentialInput | null | undefined }
export class ServerError extends Error { code; status; detail }
export function serverNotFoundError(): ServerError            // 404 SERVER_NOT_FOUND
export function serverDisabledError(): ServerError            // 403 SERVER_DISABLED
export function serverValidationError(msg: string): ServerError // 400 SERVER_VALIDATION
export function credentialKeyMissingError(): ServerError      // 500 CREDENTIAL_KEY_MISSING
export function credentialsRequiredError(): ServerError       // 500 SERVER_CREDENTIALS_REQUIRED
```

- [ ] **Step 1: Create `src/lib/servers/types.ts`** with the exact type definitions above (no placeholder fields). `DockerServerRow` mirrors the migration columns with `tls_verify: number`, `enabled: number`, `status: ServerStatus`, nullable `socket_path/host/port/mock_seed/last_*`.
- [ ] **Step 2: Create `src/lib/servers/errors.ts`** with `ServerError` (constructor `(message, code, status, detail?)`) and the six constructors above.
- [ ] **Step 3: Sanity check with tsc**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: no new errors.

---

### Task 3: Credential encryption (AES-256-GCM)

**Files:**
- Create: `src/lib/servers/encryption.ts`
- Test: `src/lib/servers/encryption.test.ts`

**Interfaces:**
- Produces:
```ts
export function deriveEncryptionKey(rawKey: string): Buffer          // sha256(rawKey) → 32 bytes
export function encryptCredentialPayload(key: string, plain: unknown): string
export function decryptCredentialPayload(key: string, envelope: string): unknown
```

- [ ] **Step 1: Write failing test**

```ts
import { describe, expect, it } from "vitest";
import { deriveEncryptionKey, encryptCredentialPayload, decryptCredentialPayload } from "./encryption";

const KEY = "test-credential-key-not-a-secret";

describe("credential encryption", () => {
  it("round-trips a payload", () => {
    const plain = { cert: "BEGIN CERT...", key: "BEGIN PRIVATE KEY...", ca: "BEGIN CERT..." };
    const envelope = encryptCredentialPayload(KEY, plain);
    expect(envelope).not.toContain("PRIVATE KEY");
    expect(envelope).not.toContain("CERT");
    expect(decryptCredentialPayload(KEY, envelope)).toEqual(plain);
  });

  it("uses a unique IV per encryption (no two envelopes are equal)", () => {
    const e1 = encryptCredentialPayload(KEY, { cert: "a", key: "b" });
    const e2 = encryptCredentialPayload(KEY, { cert: "a", key: "b" });
    expect(e1).not.toBe(e2);
  });

  it("fails on a wrong key (auth tag mismatch)", () => {
    const envelope = encryptCredentialPayload(KEY, { cert: "a", key: "b" });
    expect(() => decryptCredentialPayload("wrong-key", envelope)).toThrow();
  });

  it("fails loudly on a malformed envelope", () => {
    expect(() => decryptCredentialPayload(KEY, "garbage")).toThrow();
  });

  it("derives a stable 32-byte key", () => {
    expect(deriveEncryptionKey(KEY)).toHaveLength(32);
    expect(deriveEncryptionKey(KEY).equals(deriveEncryptionKey(KEY))).toBe(true);
  });
});
```

- [ ] **Step 2: Run test — expect FAIL (module missing)**

Run: `npx vitest run src/lib/servers/encryption.test.ts`

- [ ] **Step 3: Implement `src/lib/servers/encryption.ts`**

```ts
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export function deriveEncryptionKey(rawKey: string): Buffer {
  return createHash("sha256").update(rawKey, "utf8").digest();
}

interface Envelope {
  v: 1;
  keyVersion: 1;
  iv: string;
  tag: string;
  data: string;
}

export function encryptCredentialPayload(key: string, plain: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", deriveEncryptionKey(key), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(plain), "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  const envelope: Envelope = {
    v: 1,
    keyVersion: 1,
    iv: iv.toString("base64"),
    tag: tag.toString("base64"),
    data: data.toString("base64"),
  };
  return JSON.stringify(envelope);
}

export function decryptCredentialPayload(key: string, envelope: string): unknown {
  let parsed: Envelope;
  try {
    parsed = JSON.parse(envelope) as Envelope;
  } catch {
    throw new Error("Malformed credential envelope.");
  }
  if (parsed.v !== 1 || parsed.keyVersion !== 1) {
    throw new Error("Unsupported credential envelope version.");
  }
  const decipher = createDecipheriv(
    "aes-256-gcm",
    deriveEncryptionKey(key),
    Buffer.from(parsed.iv, "base64")
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(parsed.data, "base64")),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString("utf8"));
}
```

- [ ] **Step 4: Run test — expect PASS**

Run: `npx vitest run src/lib/servers/encryption.test.ts`

---

### Task 4: Credential storage repository

**Files:**
- Create: `src/lib/servers/credentials.ts`
- Test: `src/lib/servers/credentials.test.ts`

**Interfaces:**
- Consumes: Task 3 `encryptCredentialPayload`/`decryptCredentialPayload`; `DockerServerRow` not needed.
- Produces:
```ts
export function saveCredentialBlob(db, serverId, credentialType, encryptedPayload): void
export function getCredentialBlob(db, serverId): { credential_type; encrypted_payload; key_version } | null
export function deleteCredentialBlob(db, serverId): boolean
export function hasCredential(db, serverId): boolean
```

- [ ] **Step 1: Write failing test** — use `openDatabase(":memory:")`, insert a `docker_servers` row, save a blob, read it back, assert `hasCredential` true, delete → `hasCredential` false, and that deleting the server row cascades (re-insert server, save blob, `DELETE FROM docker_servers`, then `hasCredential` false / `getCredentialBlob` null).
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** with prepared statements:
```ts
import type { Database } from "better-sqlite3";

export interface CredentialBlobRow {
  credential_type: string;
  encrypted_payload: string;
  key_version: number;
}

export function saveCredentialBlob(
  db: Database,
  serverId: string,
  credentialType: string,
  encryptedPayload: string,
  keyVersion = 1
): void {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO docker_server_credentials (server_id, credential_type, encrypted_payload, key_version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(server_id) DO UPDATE SET
       credential_type = excluded.credential_type,
       encrypted_payload = excluded.encrypted_payload,
       key_version = excluded.key_version,
       updated_at = excluded.updated_at`
  ).run(serverId, credentialType, encryptedPayload, keyVersion, now, now);
}

export function getCredentialBlob(
  db: Database,
  serverId: string
): CredentialBlobRow | null {
  const row = db
    .prepare("SELECT credential_type, encrypted_payload, key_version FROM docker_server_credentials WHERE server_id = ?")
    .get(serverId) as CredentialBlobRow | undefined;
  return row ?? null;
}

export function deleteCredentialBlob(db: Database, serverId: string): boolean {
  return db.prepare("DELETE FROM docker_server_credentials WHERE server_id = ?").run(serverId).changes > 0;
}

export function hasCredential(db: Database, serverId: string): boolean {
  return db.prepare("SELECT 1 AS x FROM docker_server_credentials WHERE server_id = ?").get(serverId) !== undefined;
}
```
- [ ] **Step 4: Run — expect PASS.**

---

### Task 5: Server repository

**Files:**
- Create: `src/lib/servers/repository.ts`
- Test: `src/lib/servers/repository.test.ts`

**Interfaces:**
- Consumes: Task 2 `DockerServerRow`, `ServerConnectionType`, `ServerProviderKind`, `ServerStatus`.
- Produces:
```ts
export function listServers(db): DockerServerRow[]
export function getServer(db, id): DockerServerRow | null
export function createServer(db, input: {
  name: string; connectionType: ServerConnectionType; providerKind: ServerProviderKind;
  description?: string | null; socketPath?: string; host?: string; port?: number;
  tlsVerify?: boolean; enabled?: boolean; mockSeed?: string | null; status?: ServerStatus;
}): DockerServerRow
export function updateServer(db, id, patch: Partial<{name;description;connectionType;providerKind;socketPath;host;port;tlsVerify;enabled;status;mockSeed}>): DockerServerRow | null
export function deleteServer(db, id): boolean
export function setServerStatus(db, id, patch: { status: ServerStatus; lastCheckedAt?: string; lastSuccessAt?: string; lastError?: string | null }): void
export function getDefaultServer(db): DockerServerRow | null
export function countServers(db): number
```

- [ ] **Step 1: Write failing test** covering: create → row with `created_at`/`updated_at` set and `status` default `UNKNOWN`, `tls_verify` default `1`; get/list; update fields; setServerStatus writes timestamps + clears/sets last_error; delete returns true then get null; getDefaultServer returns the first seeded row (create two, assert oldest first); countServers.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** using `randomUUID()` for id, `new Date().toISOString()` timestamps. `getDefaultServer` = `SELECT * FROM docker_servers WHERE enabled = 1 ORDER BY created_at ASC, id ASC LIMIT 1`. All columns selected via `SELECT *`.
- [ ] **Step 4: Run — expect PASS.**

---

### Task 6: Audit events + AuthConfig credential key

**Files:**
- Modify: `src/lib/auth/audit.ts`, `src/lib/auth/config.ts`, `src/lib/auth/config.test.ts`

**Interfaces:**
- Produces: `AuditEvent` union adds `"SERVER_CREATED" | "SERVER_UPDATED" | "SERVER_ENABLED" | "SERVER_DISABLED" | "SERVER_DELETED" | "SERVER_CONNECTION_TESTED" | "SERVER_CONNECTION_FAILED"`. `AuthConfig` gains `credentialKey: string | null` from `DOCKER_MANAGER_CREDENTIAL_KEY` (trimmed, else null).

- [ ] **Step 1: Edit `audit.ts`** to extend the union with the 7 events.
- [ ] **Step 2: Edit `config.ts`** — add `credentialKey: env.DOCKER_MANAGER_CREDENTIAL_KEY?.trim() || null` to the returned object.
- [ ] **Step 3: Extend `config.test.ts`** — assert `credentialKey` is null when unset and parsed when set.
- [ ] **Step 4: Run tests**

Run: `npx vitest run src/lib/auth/config.test.ts src/lib/auth/audit.ts`
Expected: PASS.

---

### Task 7: Docker connection configs

**Files:**
- Create: `src/lib/docker/connections/types.ts`, `src/lib/docker/connections/local-socket.ts`, `src/lib/docker/connections/docker-tls.ts`
- Test: `src/lib/docker/connections/docker-tls.test.ts`

**Interfaces:**
- Consumes: Task 2 `DockerServerRow`, `DecryptedTlsCredentials`.
- Produces:
```ts
export type DockerConnectionConfig =
  | { kind: "local-socket"; socketPath: string }
  | { kind: "docker-tls"; host: string; port: number; ca?: string; cert: string; key: string; verifyTls: boolean }
  | { kind: "legacy-tcp"; host: string; port: number };

export interface DockerEngineOptions {
  socketPath?: string; host?: string; port?: number; protocol?: "http" | "https";
  ca?: string | Buffer; cert?: string | Buffer; key?: string | Buffer; rejectUnauthorized?: boolean;
}

export function localSocketConfig(server: DockerServerRow): DockerConnectionConfig
export function dockerTlsConfig(server: DockerServerRow, creds: DecryptedTlsCredentials): DockerConnectionConfig
export function isValidPem(value: string): boolean
```

- [ ] **Step 1: Create `types.ts`** with the two types above.
- [ ] **Step 2: Create `local-socket.ts`**:
```ts
import type { DockerServerRow } from "@/lib/servers/types";
import type { DockerConnectionConfig } from "./types";

export function localSocketConfig(server: DockerServerRow): DockerConnectionConfig {
  return { kind: "local-socket", socketPath: server.socket_path || "/var/run/docker.sock" };
}
```
- [ ] **Step 3: Create `docker-tls.ts`** with `isValidPem` (checks `-----BEGIN ` and `-----END ` markers and content length) and `dockerTlsConfig`:
```ts
import type { DockerServerRow, DecryptedTlsCredentials } from "@/lib/servers/types";
import { serverValidationError } from "@/lib/servers/errors";
import type { DockerConnectionConfig } from "./types";

export function isValidPem(value: string): boolean {
  return value.includes("-----BEGIN ") && value.includes("-----END ") && value.trim().length > 32;
}

export function dockerTlsConfig(server: DockerServerRow, creds: DecryptedTlsCredentials): DockerConnectionConfig {
  if (!server.host) throw serverValidationError("Host is required for DOCKER_TLS.");
  if (!isValidPem(creds.cert)) throw serverValidationError("Client certificate is not a valid PEM.");
  if (!isValidPem(creds.key)) throw serverValidationError("Client private key is not a valid PEM.");
  if (creds.ca !== undefined && !isValidPem(creds.ca)) {
    throw serverValidationError("CA certificate is not a valid PEM.");
  }
  return {
    kind: "docker-tls",
    host: server.host,
    port: server.port ?? 2376,
    ca: creds.ca,
    cert: creds.cert,
    key: creds.key,
    verifyTls: server.tls_verify === 1,
  };
}
```
- [ ] **Step 4: Write `docker-tls.test.ts`** — valid PEM passes; missing host throws `SERVER_VALIDATION`; bad cert/key/ca PEM throws; port defaults to 2376; `verifyTls` true when `tls_verify=1`, false when 0; `localSocketConfig` defaults socket path.
- [ ] **Step 5: Run tests — expect PASS.**

Run: `npx vitest run src/lib/docker/connections/`

---

### Task 8: `DockerEngineProvider` options constructor

**Files:**
- Modify: `src/lib/docker/docker-provider.ts`
- Test: `src/lib/docker/provider.test.ts` (new assertions)

**Interfaces:**
- Consumes: Task 7 `DockerEngineOptions`.
- Produces: `new DockerEngineProvider(opts?: DockerEngineOptions)` — empty opts → legacy env behavior (unchanged). `source` still `"docker"`.

- [ ] **Step 1: Write failing test in `provider.test.ts`** — import `DockerEngineProvider`, construct with `{ socketPath: "/tmp/nonexistent.sock" }` and assert `getSystemInfo()` rejects with `DockerProviderError` code `DOCKER_UNAVAILABLE`; construct with `{ host: "127.0.0.1", port: 59999, protocol: "http" }` and assert a connection-level rejection (DOCKER_UNAVAILABLE), i.e. the options are honored and not silently ignored.
- [ ] **Step 2: Run — expect FAIL (constructor ignores opts).**
- [ ] **Step 3: Refactor the constructor** (replace lines ~100-108):
```ts
  constructor(opts: DockerEngineOptions = {}) {
    if (opts.socketPath || opts.host || opts.protocol) {
      this.docker = new Docker({
        ...(opts.socketPath ? { socketPath: opts.socketPath } : {}),
        ...(opts.host ? { host: opts.host } : {}),
        ...(opts.port ? { port: opts.port } : {}),
        ...(opts.protocol ? { protocol: opts.protocol } : {}),
        ...(opts.ca !== undefined ? { ca: opts.ca } : {}),
        ...(opts.cert !== undefined ? { cert: opts.cert } : {}),
        ...(opts.key !== undefined ? { key: opts.key } : {}),
        ...(opts.rejectUnauthorized !== undefined ? { rejectUnauthorized: opts.rejectUnauthorized } : {}),
      });
    } else {
      const socketPath = process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock";
      this.docker = new Docker(
        process.env.DOCKER_HOST
          ? { host: process.env.DOCKER_HOST, port: Number(process.env.DOCKER_PORT ?? 2375) }
          : { socketPath }
      );
    }
  }
```
Add `import type { DockerEngineOptions } from "./connections/types";`.
- [ ] **Step 4: Run the full docker suite — expect PASS.**

Run: `npx vitest run src/lib/docker/`

---

### Task 9: Mock provider seed datasets

**Files:**
- Modify: `src/lib/docker/mock-data.ts`, `src/lib/docker/mock-provider.ts`
- Test: `src/lib/docker/mock-provider.test.ts`

**Interfaces:**
- Produces:
```ts
// mock-data.ts
export interface MockSeedDataset {
  hostname: string;
  containers: RawContainerInspect[];
}
export const MOCK_SEED_DATASETS: Record<string, MockSeedDataset>
// mock-provider.ts
export class MockDockerProvider extends BaseDockerProvider {
  constructor(opts?: { seed?: string })
}
```
Datasets `alpha` and `beta`: two containers each with **one shared id** `abc123...` (same on both) but different names (`alpha-app` / `beta-app`) and images; distinct other container ids/names. `hostname` `"server-a"` / `"server-b"`.

- [ ] **Step 1: Add to `mock-data.ts`** a builder that reuses existing normalize inputs:
```ts
function seedContainer(id: string, name: string, image: string, extra: Partial<FixtureSeed> = {}): RawContainerInspect {
  return toRawContainer({
    id,
    name,
    image,
    state: "running",
    status: "Up 2 hours",
    ports: { "8080/tcp": [{ HostIp: "0.0.0.0", HostPort: "8080" }] },
    createdAt: daysAgo(3),
    startedAt: new Date(Date.now() - 7200000).toISOString(),
    ...extra,
  });
}

export interface MockSeedDataset {
  hostname: string;
  containers: RawContainerInspect[];
}

export const MOCK_SEED_DATASETS: Record<string, MockSeedDataset> = {
  alpha: {
    hostname: "server-a",
    containers: [
      seedContainer("abc123def456abc123def456abc123def456", "alpha-app", "alpha/app:1.0", { labels: { role: "alpha" } }),
      seedContainer("a1111111111111111111111111111111111", "alpha-db", "postgres:16"),
    ],
  },
  beta: {
    hostname: "server-b",
    containers: [
      seedContainer("abc123def456abc123def456abc123def456", "beta-app", "beta/app:2.0", { labels: { role: "beta" } }),
      seedContainer("b2222222222222222222222222222222222", "beta-worker", "beta/worker:2.0"),
    ],
  },
};
```
- [ ] **Step 2: Modify `MockDockerProvider`** — add constructor `opts: { seed?: string } = {}`; store `private seed: string | null = opts.seed ?? null;`. In `getContainers`, when `seed && MOCK_SEED_DATASETS[seed]` exists, build from that dataset (normalize + stats as today). `computeSystemInfo` derives `hostname`, `serverVersion: "28.0.0"`, `osType: "linux"`, `arch: "amd64"`, and counts from the seeded containers; images = `enrichImages([normalizeImage({...})], containers)` with one image per distinct container image (use `normalizeImage` with a minimal raw `{Id, RepoTags:[name], ...}` — reuse the pattern in `MOCK_RAW_IMAGES`); volumes = `[]`; networks = `[]`. For the default (no seed) path, behavior is byte-for-byte unchanged.
- [ ] **Step 3: Write tests in `mock-provider.test.ts`**:
  - `new MockDockerProvider({ seed: "alpha" })` → `listContainers()` contains `alpha-app` and NOT `beta-app`.
  - seed `beta` → contains `beta-app`, NOT `alpha-app`.
  - both seeds expose container id `abc123def456abc123def456abc123def456`; `getContainer("abc123")` returns `alpha-app` for seed alpha and `beta-app` for seed beta.
  - `getSystemInfo().hostname === "server-a"` / `"server-b"`.
  - default constructor unchanged: `MOCK_HOSTNAME` still `"vps-hbo"`.
- [ ] **Step 4: Run — expect PASS.**

Run: `npx vitest run src/lib/docker/mock-provider.test.ts`

---

### Task 10: Provider factory

**Files:**
- Create: `src/lib/docker/provider-factory.ts`
- Test: `src/lib/docker/provider-factory.test.ts`

**Interfaces:**
- Consumes: Tasks 2, 7, 8, 9.
- Produces:
```ts
export class DockerProviderFactory {
  static create(server: DockerServerRow, creds?: DecryptedTlsCredentials): DockerProvider
}
```

- [ ] **Step 1: Write failing test** — mock-kind + seed → `MockDockerProvider` returns `alpha-app`; LOCAL_SOCKET with a fake socket path → `DockerEngineProvider` whose `getSystemInfo()` rejects with `DOCKER_UNAVAILABLE` (proves real provider is built, not mock); DOCKER_TLS without creds throws `SERVER_CREDENTIALS_REQUIRED`; DOCKER_TLS with creds builds a TLS config (assert the provider `source === "docker"`); LEGACY_TCP builds a provider; unknown connection type throws.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `provider-factory.ts`**:
```ts
import { DockerEngineProvider } from "./docker-provider";
import { MockDockerProvider } from "./mock-provider";
import type { DockerProvider } from "./provider";
import type { DockerConnectionConfig, DockerEngineOptions } from "./connections/types";
import { localSocketConfig } from "./connections/local-socket";
import { dockerTlsConfig } from "./connections/docker-tls";
import { credentialsRequiredError } from "@/lib/servers/errors";
import type { DockerServerRow, DecryptedTlsCredentials } from "@/lib/servers/types";

function toDockerodeOptions(config: DockerConnectionConfig): DockerEngineOptions {
  switch (config.kind) {
    case "local-socket":
      return { socketPath: config.socketPath };
    case "docker-tls":
      return {
        host: config.host,
        port: config.port,
        protocol: "https",
        ca: config.ca,
        cert: config.cert,
        key: config.key,
        rejectUnauthorized: config.verifyTls,
      };
    case "legacy-tcp":
      return { host: config.host, port: config.port, protocol: "http" };
  }
}

export class DockerProviderFactory {
  static create(server: DockerServerRow, creds?: DecryptedTlsCredentials): DockerProvider {
    if (server.provider_kind === "mock") {
      return new MockDockerProvider({ seed: server.mock_seed ?? undefined });
    }
    let config: DockerConnectionConfig;
    switch (server.connection_type) {
      case "LOCAL_SOCKET":
        config = localSocketConfig(server);
        break;
      case "DOCKER_TLS":
        if (!creds) throw credentialsRequiredError();
        config = dockerTlsConfig(server, creds);
        break;
      case "LEGACY_TCP":
        config = { kind: "legacy-tcp", host: server.host ?? "127.0.0.1", port: server.port ?? 2375 };
        break;
      default:
        throw credentialsRequiredError(); // unreachable; connection_type has a CHECK constraint
    }
    return new DockerEngineProvider(toDockerodeOptions(config));
  }
}
```
- [ ] **Step 4: Run — expect PASS.**

Run: `npx vitest run src/lib/docker/provider-factory.test.ts`

---

### Task 11: Server service (validation, CRUD, resolve, test)

**Files:**
- Create: `src/lib/servers/service.ts`
- Test: `src/lib/servers/service.test.ts`

**Interfaces:**
- Consumes: Tasks 2–10, `getAuthConfig`/`AuthConfig` (`credentialKey`), `SessionUser` (from `@/lib/auth/sessions`), `recordAuditEvent`, `DockerProviderError`.
- Produces:
```ts
export function serverView(row: DockerServerRow, hasCreds: boolean): ServerView
export function listServerViews(db): ServerView[]
export function getServerView(db, id): ServerView | null
export function validateServerInput(input: ServerCreateInput): void            // throws serverValidationError
export function createServer(db, config, input: ServerCreateInput, opts: { actor: SessionUser }): ServerView
export function updateServer(db, config, id, patch: ServerUpdateInput, opts: { actor: SessionUser }): ServerView
export function deleteServer(db, id, opts: { actor: SessionUser }): void
export function testConnection(db, config, id, opts: { actor: SessionUser; ip?: string }): Promise<ConnectionTestResult>
export function resolveServerProvider(db, config, serverId): Promise<{ view: ServerView; provider: DockerProvider }>
export function sanitizeConnectionMessage(e: unknown): string
export interface ConnectionTestResult {
  ok: boolean;
  server?: { id: string; name: string; status: ServerStatus; dockerVersion?: string; apiVersion?: string | null; os?: string | null; architecture?: string | null };
  error?: string;
}
```

- [ ] **Step 1: Write failing test** covering:
  - validation: empty name → 400; bad connectionType → 400; TLS without host → 400; TLS without creds on create → 400; LOCAL_SOCKET ok.
  - create persists + audits `SERVER_CREATED` (metadata contains `server_id`, `connection_type`, NOT credentials); returns `ServerView` without secrets.
  - update with `credentials: {…}` replaces; `credentials: undefined` keeps; `credentials: null` removes; `enabled` toggle emits `SERVER_ENABLED`/`SERVER_DISABLED`.
  - delete removes row + creds (cascade) + audits.
  - `resolveServerProvider` for a mock server returns a provider (seed from `mock_seed`); for unknown id throws `SERVER_NOT_FOUND`; for disabled server throws `SERVER_DISABLED` **before any connection** (mock provider would succeed — assert it throws instead).
  - `testConnection` on a mock server returns `{ ok: true, server: { status: "ONLINE", dockerVersion } }`, sets status ONLINE + last_success_at, audits `SERVER_CONNECTION_TESTED`; on a local-socket provider pointing at a nonexistent socket returns `{ ok: false, error: <sanitized> }` with no socket path in the message, sets status ERROR, audits `SERVER_CONNECTION_FAILED`.
  - `sanitizeConnectionMessage` strips PEM markers, socket paths, and host strings.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `service.ts`.** Key logic:

Validation:
```ts
const VALID_CONNECTION_TYPES = ["LOCAL_SOCKET", "DOCKER_TLS"] as const;

export function validateServerInput(input: ServerCreateInput): void {
  if (!input.name || input.name.trim().length === 0) throw serverValidationError("Name is required.");
  if (input.name.trim().length > 80) throw serverValidationError("Name must be 80 characters or fewer.");
  if (!VALID_CONNECTION_TYPES.includes(input.connectionType)) {
    throw serverValidationError("Unsupported connection type.");
  }
  if (input.connectionType === "DOCKER_TLS") {
    if (!input.host || input.host.trim().length === 0) throw serverValidationError("Host is required for Docker TLS connections.");
    if (input.port !== undefined && (!Number.isInteger(input.port) || input.port < 1 || input.port > 65535)) {
      throw serverValidationError("Port must be between 1 and 65535.");
    }
  }
}
```

Credential encryption/decryption helpers (private):
```ts
function getKey(config: AuthConfig): string {
  if (!config.credentialKey) throw credentialKeyMissingError();
  return config.credentialKey;
}
function saveTlsCredentials(db, config, serverId, creds: ServerCredentialInput): void {
  const envelope = encryptCredentialPayload(getKey(config), creds);
  saveCredentialBlob(db, serverId, "TLS_PEM", envelope);
}
function decryptTlsCredentials(db, config, serverId): DecryptedTlsCredentials {
  const blob = getCredentialBlob(db, serverId);
  if (!blob) throw credentialsRequiredError();
  return decryptCredentialPayload(getKey(config), blob.encrypted_payload) as DecryptedTlsCredentials;
}
```

`createServer`:
```ts
export function createServer(db, config, input: ServerCreateInput, opts: { actor: SessionUser }): ServerView {
  validateServerInput(input);
  if (input.connectionType === "DOCKER_TLS" && !input.credentials) {
    throw serverValidationError("TLS credentials are required.");
  }
  if (input.connectionType === "DOCKER_TLS" && input.credentials) {
    validateTlsCredentials(input.credentials); // uses isValidPem; throws serverValidationError
  }
  const row = repositoryCreateServer(db, {
    name: input.name.trim(),
    description: input.description?.trim() || null,
    connectionType: input.connectionType,
    providerKind: "docker",
    socketPath: input.connectionType === "LOCAL_SOCKET" ? (input.socketPath?.trim() || "/var/run/docker.sock") : undefined,
    host: input.connectionType === "DOCKER_TLS" ? input.host!.trim() : undefined,
    port: input.connectionType === "DOCKER_TLS" ? (input.port ?? 2376) : undefined,
    tlsVerify: input.tlsVerify !== false,
    enabled: input.enabled !== false,
  });
  if (input.connectionType === "DOCKER_TLS" && input.credentials) {
    saveTlsCredentials(db, config, row.id, input.credentials);
  }
  recordAuditEvent(db, "SERVER_CREATED", {
    userId: opts.actor.id,
    metadata: { server_id: row.id, server_name: row.name, connection_type: row.connection_type, result: "ok" },
  });
  return serverView(row, hasCredential(db, row.id));
}
```

`updateServer` (credential semantics: undefined=keep, null=remove, object=replace):
```ts
export function updateServer(db, config, id, patch, opts) {
  const existing = getServer(db, id);
  if (!existing) throw serverNotFoundError();
  const input: ServerUpdateInput = patch;
  if (input.connectionType) validateServerInput({ ...input, name: input.name ?? existing.name } as ServerCreateInput);
  const connectionType = (input.connectionType ?? existing.connection_type) as ServerConnectionType;
  if (connectionType === "DOCKER_TLS" && input.credentials && !isValidPem(input.credentials.key)) {
    throw serverValidationError("Client private key is not a valid PEM.");
  }
  if (connectionType === "DOCKER_TLS" && !hasCredential(db, id) && !input.credentials) {
    throw serverValidationError("TLS credentials are required for a Docker TLS server.");
  }
  const wasEnabled = existing.enabled === 1;
  const row = repositoryUpdateServer(db, id, {
    ...(input.name !== undefined ? { name: input.name.trim() } : {}),
    ...(input.description !== undefined ? { description: input.description?.trim() || null } : {}),
    ...(input.connectionType !== undefined ? { connectionType: input.connectionType } : {}),
    ...(input.socketPath !== undefined ? { socketPath: input.socketPath.trim() || "/var/run/docker.sock" } : {}),
    ...(input.host !== undefined ? { host: input.host.trim() } : {}),
    ...(input.port !== undefined ? { port: input.port } : {}),
    ...(input.tlsVerify !== undefined ? { tlsVerify: input.tlsVerify } : {}),
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
  });
  if (!row) throw serverNotFoundError();
  if (input.credentials) saveTlsCredentials(db, config, id, input.credentials);
  else if (input.credentials === null) deleteCredentialBlob(db, id);
  if (input.enabled !== undefined && wasEnabled !== input.enabled) {
    recordAuditEvent(db, input.enabled ? "SERVER_ENABLED" : "SERVER_DISABLED", {
      userId: opts.actor.id,
      metadata: { server_id: id, server_name: row.name, connection_type: row.connection_type, result: "ok" },
    });
  }
  recordAuditEvent(db, "SERVER_UPDATED", {
    userId: opts.actor.id,
    metadata: { server_id: id, server_name: row.name, connection_type: row.connection_type, result: "ok" },
  });
  return serverView(row, hasCredential(db, id));
}
```

`resolveServerProvider` (authorization must already be done by the caller; disabled check precedes decryption):
```ts
export async function resolveServerProvider(db, config, serverId): Promise<{ view: ServerView; provider: DockerProvider }> {
  const row = getServer(db, serverId);
  if (!row) throw serverNotFoundError();
  if (row.enabled !== 1) throw serverDisabledError();
  let creds: DecryptedTlsCredentials | undefined;
  if (row.connection_type === "DOCKER_TLS") creds = decryptTlsCredentials(db, config, serverId);
  const provider = DockerProviderFactory.create(row, creds);
  return { view: serverView(row, hasCredential(db, serverId)), provider };
}
```

`sanitizeConnectionMessage`:
```ts
export function sanitizeConnectionMessage(e: unknown): string {
  const message = e instanceof Error ? e.message : String(e);
  let out = message
    .replace(/-----BEGIN [A-Z ]*-----[\s\S]*?-----END [A-Z ]*-----/g, "[redacted PEM]")
    .replace(process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock", "[docker socket]")
    .replace(/\/var\/run\/docker\.sock/g, "[docker socket]");
  if (process.env.DOCKER_HOST) out = out.split(process.env.DOCKER_HOST).join("[docker host]");
  if (/tls|certificate/i.test(out) && /verify|validat|handshake|self.signed/i.test(out)) {
    out = "TLS certificate validation failed.";
  } else if (/ECONNREFUSED|EACCES|ENOENT|EADDRINUSE/.test(out)) {
    out = "Connection refused.";
  } else if (/ENOTFOUND|EHOSTUNREACH|EAI_AGAIN/.test(out)) {
    out = "Host unreachable.";
  } else if (/ETIMEDOUT|timeout/i.test(out)) {
    out = "Connection timed out.";
  }
  return out.length > 120 ? `${out.slice(0, 120)}…` : out;
}
```

`testConnection` (read-only; only `getSystemInfo`):
```ts
export async function testConnection(db, config, id, opts): Promise<ConnectionTestResult> {
  const row = getServer(db, id);
  if (!row) throw serverNotFoundError();
  if (row.enabled !== 1) throw serverDisabledError();
  let creds: DecryptedTlsCredentials | undefined;
  if (row.connection_type === "DOCKER_TLS") creds = decryptTlsCredentials(db, config, id);
  const provider = DockerProviderFactory.create(row, creds);
  const now = new Date().toISOString();
  try {
    const info = await provider.getSystemInfo();
    setServerStatus(db, id, { status: "ONLINE", lastCheckedAt: now, lastSuccessAt: now, lastError: null });
    recordAuditEvent(db, "SERVER_CONNECTION_TESTED", {
      userId: opts.actor.id,
      metadata: { server_id: id, server_name: row.name, connection_type: row.connection_type, result: "ok" },
    });
    return {
      ok: true,
      server: {
        id, name: row.name, status: "ONLINE",
        dockerVersion: info.serverVersion, apiVersion: info.apiVersion,
        os: info.operatingSystem, architecture: info.arch,
      },
    };
  } catch (e) {
    const message = sanitizeConnectionMessage(e);
    setServerStatus(db, id, { status: "ERROR", lastCheckedAt: now, lastError: message });
    recordAuditEvent(db, "SERVER_CONNECTION_FAILED", {
      userId: opts.actor.id,
      metadata: { server_id: id, server_name: row.name, connection_type: row.connection_type, result: "failed" },
    });
    return { ok: false, error: `Unable to connect to ${row.name}.`, detail: message };
  }
}
```
(`ConnectionTestResult` gains an optional `detail` field for the sanitized category message.)
- [ ] **Step 4: Run — expect PASS.**

Run: `npx vitest run src/lib/servers/service.test.ts`

---

### Task 12: Server authorization

**Files:**
- Create: `src/lib/servers/authorization.ts`
- Test: `src/lib/servers/authorization.test.ts`

**Interfaces:**
- Consumes: `SessionUser` from `@/lib/auth/sessions`.
- Produces:
```ts
export function canManageServers(user: SessionUser | null): boolean   // user?.role === "admin"
export function requireAdmin(user: SessionUser | null): void          // throws ServerError 403 SERVER_ADMIN_REQUIRED
```

- [ ] **Step 1: Write test** — admin → true; viewer → false; null → false; `requireAdmin` throws for viewer/null.
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement** (add `serverAdminRequiredError()` to `errors.ts`: `403 SERVER_ADMIN_REQUIRED`).
- [ ] **Step 4: Run — expect PASS.**

---

### Task 13: Default-server bootstrap + wiring

**Files:**
- Create: `src/lib/servers/bootstrap.ts`
- Test: `src/lib/servers/bootstrap.test.ts`
- Modify: `src/app/api/auth/login/route.ts`

**Interfaces:**
- Consumes: Task 5 repository.
- Produces: `export function ensureDefaultServer(db: Database): DockerServerRow | null` — seeds a `Local Docker` record only when `docker_servers` is empty. Logic per spec §10 (DOCKER_PROVIDER=docker → LOCAL_SOCKET or LEGACY_TCP from env; else mock LOCAL_SOCKET). Idempotent.

- [ ] **Step 1: Write failing test** — with env `DOCKER_PROVIDER` unset → seeds a mock LOCAL_SOCKET `Local Docker`; second call does not duplicate; with `DOCKER_PROVIDER=docker` + `DOCKER_SOCKET_PATH=/tmp/x.sock` → docker LOCAL_SOCKET with that path; with `DOCKER_PROVIDER=docker` + `DOCKER_HOST=10.0.0.5` → LEGACY_TCP host `10.0.0.5`; with pre-existing servers → returns existing default, seeds nothing. (Set/restore `process.env` in the test; `vi.stubEnv`/`vi.unstubAllEnvs`.)
- [ ] **Step 2: Run — expect FAIL.**
- [ ] **Step 3: Implement `bootstrap.ts`** (id = `randomUUID()`).
- [ ] **Step 4: Wire into `login/route.ts`** — after `await ensureAdminUser(db, config)` (the existing line ~78), add `ensureDefaultServer(db);`.
- [ ] **Step 5: Run — expect PASS** (existing login tests still pass).

Run: `npx vitest run src/lib/servers/bootstrap.test.ts src/app/api/auth/auth-routes.test.ts`

---

### Task 14: Server management API routes

**Files:**
- Create: `src/app/api/servers/route.ts`, `src/app/api/servers/[id]/route.ts`, `src/app/api/servers/[id]/test/route.ts`
- Test: `src/app/api/servers/servers-routes.test.ts`

**Interfaces:**
- Consumes: Tasks 6, 11, 12; `withAuth` from `@/lib/auth/api`; `verifySameOrigin` from `@/lib/auth/csrf`; `SessionUser`.
- Produces: route handlers per spec §9. Request/response shapes:
```ts
// POST /api/servers  body: ServerCreateInput
// PATCH /api/servers/:id body: ServerUpdateInput (credentials undefined=keep, null=remove, object=replace)
// POST /api/servers/:id/test → { ok: boolean; server?: {...}; error?: string; detail?: string }
// All responses are ApiEnvelope-wrapped: { data: ... } on success, { error: { code, message, detail? } } on failure.
```

- [ ] **Step 1: Write failing test** (`servers-routes.test.ts`) using the `auth-routes.test.ts` harness pattern (`vi.mock("@/lib/db")` → `state.db`, `vi.mock("next/headers")`; env `DOCKER_MANAGER_CREDENTIAL_KEY` set via `vi.hoisted`). Seed an admin user (`createUser` role admin) and a viewer (`createUser` role viewer), create sessions manually for cookies. Cover:
  - `GET /api/servers` unauthenticated → 401; authenticated admin/viewer → 200 list with `credentialConfigured: false`, and `JSON.stringify(body)` contains neither `"PRIVATE KEY"` nor `"BEGIN CERT"` nor `"DOCKER_MANAGER_CREDENTIAL_KEY"`.
  - `POST /api/servers` viewer → 403; admin + missing origin → 403 CSRF; admin + bad origin → 403; admin + valid → 201-ish 200 with `ServerView`, row exists, `SERVER_CREATED` audit present with safe metadata (no credential fields).
  - `POST` with `connectionType: "DOCKER_TLS"` but **no credentials** → 400; with `providerKind: "mock"` in body → still created as `docker` kind (provider_kind ignored), or rejected — assert the stored row has `provider_kind === "docker"`.
  - `PATCH /api/servers/:id` admin sets `enabled: false` → `SERVER_DISABLED` audit; re-enable → `SERVER_ENABLED`.
  - `DELETE /api/servers/:id` admin → 200, row gone, creds cascade-gone.
  - `POST /api/servers/:id/test` admin on a mock server → `{ ok: true, status: "ONLINE" }`; on unknown id → 404; on a disabled mock server → 403 (never connects).
  - `PATCH` attempt to inject `mock_seed` or `providerKind` → ignored (stored row unchanged).
- [ ] **Step 2: Run — expect FAIL (routes missing).**
- [ ] **Step 3: Implement routes.**

`src/app/api/servers/route.ts`:
```ts
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { verifySameOrigin } from "@/lib/auth/csrf";
import { canManageServers, requireAdmin } from "@/lib/servers/authorization";
import { createServer, listServerViews, type ConnectionTestResult } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";

export const dynamic = "force-dynamic";

export async function GET() {
  return withAuth(async (session) => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    return NextResponse.json({ data: listServerViews(db) });
  });
}

export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) {
    return NextResponse.json({ error: { code: "CSRF", message: "Cross-origin request rejected." } }, { status: 403 });
  }
  return withAuth(async (session) => {
    requireAdmin(session.user);
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: { code: "SERVER_VALIDATION", message: "Malformed request body." } }, { status: 400 });
    }
    try {
      const view = createServer(db, config, body as Parameters<typeof createServer>[2], { actor: session.user });
      return NextResponse.json({ data: view });
    } catch (e) {
      if (e instanceof ServerError) {
        return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status });
      }
      throw e;
    }
  });
}
```

`src/app/api/servers/[id]/route.ts`: `GET` (auth) → `getServerView` (404 if null); `PATCH`/`DELETE` (auth + admin + CSRF) using `updateServer`/`deleteServer`, mapping `ServerError`. Same error-mapping helper as POST.

`src/app/api/servers/[id]/test/route.ts`:
```ts
export async function POST(req: NextRequest) {
  if (!verifySameOrigin(req)) return csrfResponse();
  return withAuth(async (session) => {
    requireAdmin(session.user);
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    const { id } = await params(req); // Promise<{ id: string }>
    try {
      const result: ConnectionTestResult = await testConnection(db, config, id, {
        actor: session.user,
        ip: req.headers.get("x-forwarded-for")?.split(",")[0].trim() ?? undefined,
      });
      return NextResponse.json({ data: result });
    } catch (e) {
      if (e instanceof ServerError) return apiErrorFromServer(e);
      throw e;
    }
  });
}
```
(Use `export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> })` per Next 16 — `params` is a Promise.)
- [ ] **Step 4: Run — expect PASS.**

Run: `npx vitest run src/app/api/servers/servers-routes.test.ts`

---

### Task 15: Server-scoped Docker API routes + multi-server isolation

**Files:**
- Create:
  `src/app/api/servers/[serverId]/system/route.ts`
  `src/app/api/servers/[serverId]/containers/route.ts`
  `src/app/api/servers/[serverId]/containers/[containerId]/route.ts`
  `src/app/api/servers/[serverId]/containers/[containerId]/logs/route.ts`
  `src/app/api/servers/[serverId]/containers/[containerId]/stats/route.ts`
  `src/app/api/servers/[serverId]/images/route.ts`
  `src/app/api/servers/[serverId]/volumes/route.ts`
  `src/app/api/servers/[serverId]/networks/route.ts`
  `src/app/api/servers/[serverId]/compose/route.ts`
- Create helper: `src/lib/servers/api-helpers.ts`
- Test: `src/app/api/servers/[serverId]/server-data-routes.test.ts`

**Interfaces:**
- Consumes: `resolveServerProvider`, `ServerError`, `DockerProviderError`, `apiOk`/`apiError` from `@/lib/api`, `withAuth`.
- Produces:
```ts
// api-helpers.ts
export function apiErrorFromServer(e: unknown): NextResponse
export async function withServerApi(db, config, serverId, fn: (provider: DockerProvider) => Promise<unknown>): Promise<NextResponse>
```
`withServerApi`: resolve provider → run `fn` → `apiOk(data, provider.source)` and `touchServerStatus(db, serverId, true)`; on failure map `ServerError` (404/403), `DockerProviderError` (sanitized via `sanitizeConnectionMessage`), else `INTERNAL_ERROR`, and `touchServerStatus(db, serverId, false, message)`.

- [ ] **Step 1: Write failing test** (`server-data-routes.test.ts`) — harness as Task 14, but seed **two mock servers** via `repository.createServer`:
  - Server A: `providerKind: "mock"`, `mockSeed: "alpha"`.
  - Server B: `providerKind: "mock"`, `mockSeed: "beta"`.
  Seed admin + session. Cover:
  - `GET /api/servers/A/containers` → contains `alpha-app`, NOT `beta-app`.
  - `GET /api/servers/B/containers` → contains `beta-app`, NOT `alpha-app`.
  - `GET /api/servers/A/containers/abc123` → name `alpha-app`; `GET /api/servers/B/containers/abc123` → name `beta-app` (same container id, resolved per server).
  - `GET /api/servers/A/system` → hostname `server-a`; `B` → `server-b`.
  - unknown serverId → 404; disabled server → 403 (mock would succeed — assert it is rejected instead); unauthenticated → 401; viewer can read (200) but `POST`/`PATCH`/`DELETE` → 405.
  - `GET /api/servers/A/images`/`volumes`/`networks`/`compose` → 200, source `mock`.
  - Response bodies contain no credential/PEM material.
- [ ] **Step 2: Run — expect FAIL (routes missing).**
- [ ] **Step 3: Implement `api-helpers.ts`** and the nine route files. Each route follows:
```ts
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { withAuth } from "@/lib/auth/api";
import { withServerApi } from "@/lib/servers/api-helpers";

export const dynamic = "force-dynamic";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ serverId: string }> }) {
  const { serverId } = await params;
  return withAuth(async () => {
    const config = getAuthConfig();
    const db = getAppDb(config.databasePath);
    return withServerApi(db, config, serverId, (provider) => provider.listContainers());
  });
}

export async function POST() { return methodNotAllowed(); }
export async function PUT() { return methodNotAllowed(); }
export async function PATCH() { return methodNotAllowed(); }
export async function DELETE() { return methodNotAllowed(); }
```
`[containerId]` routes use `params` `{ serverId, containerId }` and call `provider.getContainer/…`; the container detail route validates `containerId` with `isValidContainerId`.
- [ ] **Step 4: Run — expect PASS.**

Run: `npx vitest run "src/app/api/servers/[serverId]/server-data-routes.test.ts"`

---

### Task 16: Legacy page 307 redirects

**Files:**
- Modify: `src/app/(app)/page.tsx`, `src/app/(app)/containers/page.tsx`, `src/app/(app)/containers/[id]/page.tsx`, `src/app/(app)/images/page.tsx`, `src/app/(app)/volumes/page.tsx`, `src/app/(app)/networks/page.tsx`, `src/app/(app)/compose/page.tsx`

**Interfaces:**
- Consumes: `getAppDb`, `getAuthConfig`, `getDefaultServer`, `requirePageAuth`.
- Produces: each legacy page issues a server-side 307 redirect; falls back to the legacy `getDockerProvider()` path only when no server is configured.

- [ ] **Step 1: Create a shared helper `src/lib/servers/legacy-redirect.ts`**:
```ts
import { redirect } from "next/navigation";
import { getAppDb } from "@/lib/db";
import { getAuthConfig } from "@/lib/auth/config";
import { getDefaultServer } from "./repository";

export function resolveLegacyServerId(): string | null {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  const server = getDefaultServer(db);
  return server?.id ?? null;
}

export function redirectToServer(defaultId: string | null, build: (serverId: string) => string): string | null {
  if (!defaultId) return null;
  return build(defaultId);
}
```
- [ ] **Step 2: Modify each legacy page** — at the top of the page component, after `requirePageAuth()`:
```ts
const serverId = resolveLegacyServerId();
if (serverId) redirect(`/servers/${serverId}/containers`);
// else: existing legacy render path via getDockerProvider()
```
For `/` → `/servers/${serverId}`; `/containers` → `/servers/${serverId}/containers`; `/containers/[id]` → `/servers/${serverId}/containers/${id}`; `/images` → `/servers/${serverId}/images`; `/volumes` → `/servers/${serverId}/volumes`; `/networks` → `/servers/${serverId}/networks`; `/compose` → `/servers/${serverId}/compose`. Keep the existing legacy render code as the no-server fallback.
- [ ] **Step 3: Verify build typechecks** (redirects keep the legacy path reachable).

Run: `npx tsc --noEmit -p tsconfig.json`

---

### Task 17: Server-scoped RSC pages

**Files:**
- Create:
  `src/app/(app)/servers/[serverId]/page.tsx` (dashboard)
  `.../containers/page.tsx`
  `.../containers/[containerId]/page.tsx`
  `.../images/page.tsx`
  `.../volumes/page.tsx`
  `.../networks/page.tsx`
  `.../compose/page.tsx`

**Interfaces:**
- Consumes: `resolveServerProvider` (Task 11), `requirePageAuth`, existing view components (`DashboardView`, `ContainersTable`, `ContainerDetail`, `ImagesView`, `VolumesView`, `NetworksView`, `ComposeView`), `ServerStatusBadge` (Task 18).
- Produces: async server components rendering the same views as the legacy pages, plus a server-aware header (`ServerPageHeader` inline: server name + status badge).

- [ ] **Step 1: Create `src/components/servers/server-status-badge.tsx`** (client component, takes `status: ServerStatus` and optional `className`), mapping UNKNOWN→muted, ONLINE→success, OFFLINE→muted, ERROR→destructive, DISABLED→outline, with a dot + label.
- [ ] **Step 2: Create the dashboard page** (`.../servers/[serverId]/page.tsx`) as the pattern all others copy:
```tsx
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { requirePageAuth } from "@/lib/auth/require";
import { resolveServerProvider } from "@/lib/servers/service";
import { ServerError } from "@/lib/servers/errors";
import { DashboardView, type DashboardData } from "@/components/dashboard/dashboard-view";
import { ServerStatusBadge } from "@/components/servers/server-status-badge";
import { PageWithError } from "@/components/docker/page-frames";
import { Skeleton } from "@/components/ui/skeleton";
import { Card, CardContent } from "@/components/ui/card";

export const dynamic = "force-dynamic";

export default async function ServerDashboardPage({ params }: { params: Promise<{ serverId: string }> }) {
  await requirePageAuth();
  const { serverId } = await params;
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Loader serverId={serverId} />
    </Suspense>
  );
}

async function Loader({ serverId }: { serverId: string }) {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  let view;
  try {
    ({ view } = await resolveServerProvider(db, config, serverId));
  } catch (e) {
    if (e instanceof ServerError) {
      if (e.status === 404) redirect("/");
      return (
        <PageWithError title="Server unavailable" description={view?.name ?? "Docker server"}>
          <p className="text-sm text-muted-foreground">{e.message}</p>
        </PageWithError>
      );
    }
    throw e;
  }
  let data: DashboardData | null = null;
  let error: { code: string; message: string } | null = null;
  try {
    const { provider } = await resolveServerProvider(db, config, serverId);
    const [system, containers, images, volumes, networks] = await Promise.all([
      provider.getSystemInfo(), provider.listContainers(), provider.listImages(),
      provider.listVolumes(), provider.listNetworks(),
    ]);
    data = { system, containers, images, volumes, networks };
  } catch (e2) {
    error = {
      code: e2 instanceof Error && "code" in e2 ? String((e2 as { code: string }).code) : "INTERNAL_ERROR",
      message: e2 instanceof Error ? e2.message : "An unexpected error occurred.",
    };
  }
  return (
    <div className="space-y-4">
      <ServerPageHeader name={view.name} status={view.status} />
      <DashboardView data={data} error={error} />
    </div>
  );
}

function ServerPageHeader({ name, status }: { name: string; status: ServerStatus }) {
  return (
    <div className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className="font-medium text-foreground">{name}</span>
      <ServerStatusBadge status={status} />
    </div>
  );
}
```
(Note: resolve the provider once and reuse it for all five calls instead of resolving twice — in the real implementation resolve once at the top of `Loader` and reuse `provider`.)
- [ ] **Step 3: Create the containers/detail/images/volumes/networks/compose pages** by copying the legacy page bodies and replacing `getDockerProvider()` with the provider from `resolveServerProvider`, adding the server header, and threading `serverId` where client components need it (see Task 20 for detail/log/stats). Detail page: `resolveServerProvider` → `provider.getContainer(containerId)`; if `null` → `notFound()`. Container pages use `isValidContainerId`.
- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit -p tsconfig.json`
Expected: clean.

---

### Task 18: Server selector + topbar + layout wiring

**Files:**
- Create: `src/components/servers/server-selector.tsx`
- Modify: `src/app/(app)/layout.tsx`, `src/components/layout/app-shell.tsx`, `src/components/layout/topbar.tsx`, `src/hooks/use-system-info.ts`

**Interfaces:**
- Produces:
```ts
export interface ServerSummary { id: string; name: string; status: ServerStatus }
// server-selector.tsx (client)
export function ServerSelector({ servers, serverId }: { servers: ServerSummary[]; serverId?: string | null })
// (app)/layout.tsx now also calls ensureDefaultServer + lists servers server-side and passes
//   servers={serverSummaries} to AppShell
// use-system-info.ts: useSystemInfo(serverId?: string | null) → fetches
//   `/api/servers/${serverId}/system` when serverId given, else `/api/system`
```
- `ServerSelector` derives the current path via `usePathname()`; clicking a server navigates with `router.push` rewriting the `/servers/[oldId]` prefix (or prepending it for legacy paths) while preserving the trailing section.

- [ ] **Step 1: Create `ServerSelector`** (client). Extract `serverId` from pathname: `/servers/<id>[/...]`. On select `newId`:
```ts
const pathname = usePathname();
const router = useRouter();
function targetFor(newId: string): string {
  const m = pathname.match(/^\/servers\/[^/]+(\/.*)?$/);
  if (m) return `/servers/${newId}${m[1] ?? ""}`;
  if (pathname === "/") return `/servers/${newId}`;
  return `/servers/${newId}${pathname}`;
}
```
Render a `Select` (`@/components/ui/select`) with `value={serverId}` and items from `servers`; each item shows a `ServerStatusBadge` dot. Use `onValueChange={(v) => v && router.push(targetFor(v))}`. Show a "No servers" disabled state when empty.
- [ ] **Step 2: Modify `(app)/layout.tsx`** (server component):
```tsx
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { ensureDefaultServer } from "@/lib/servers/bootstrap";
import { listServers } from "@/lib/servers/repository";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  ensureDefaultServer(db);
  const servers = listServers(db).map((s) => ({ id: s.id, name: s.name, status: s.status }));
  return (
    <RefreshProvider>
      <AppShell servers={servers}>{children}</AppShell>
    </RefreshProvider>
  );
}
```
- [ ] **Step 3: Modify `app-shell.tsx`** to accept `servers: ServerSummary[]` and pass to `Topbar`.
- [ ] **Step 4: Modify `topbar.tsx`** — accept `servers`; derive current serverId from `usePathname()`; replace the existing hostname/dot block with `<ServerSelector servers={servers} serverId={currentServerId} />`; keep `useSystemInfo(currentServerId)` for the Docker-version badge and the refresh button.
- [ ] **Step 5: Modify `use-system-info.ts`** to accept `serverId?: string | null` and fetch `serverId ? `/api/servers/${serverId}/system` : "/api/system"`.
- [ ] **Step 6: Modify `sidebar-content.tsx` `ServerFooter`** to accept/derive the current `serverId` (usePathname) and pass it to `useSystemInfo(serverId)`.
- [ ] **Step 7: Typecheck + lint**

Run: `npm run lint && npx tsc --noEmit -p tsconfig.json`

---

### Task 19: (merged into Task 18) — done above via ServerFooter change.

---

### Task 20: Server-aware container detail/logs/stats

**Files:**
- Modify: `src/components/containers/container-detail.tsx`, `src/components/docker/log-viewer.tsx`, `src/components/docker/stats-view.tsx`
- Test: `src/components/containers/container-detail.test.tsx` (new) and/or extend `log-viewer`/`stats-view` tests if present

**Interfaces:**
- Produces: `ContainerDetail({ container, serverId })`; `LogViewer({ containerId, serverId, ... })`; `StatsView({ containerId, serverId, ... })`. Logs/stats fetch URLs become `/api/servers/${serverId}/containers/${containerId}/logs` and `.../stats`.

- [ ] **Step 1: Modify `log-viewer.tsx`** — add `serverId: string` prop; fetch path:
```ts
return await fetchApi<LogLine[]>(
  `/api/servers/${serverId}/containers/${containerId}/logs?lines=${TAIL_DEFAULT}&stream=${stream}`
);
```
- [ ] **Step 2: Modify `stats-view.tsx`** — add `serverId: string` prop; fetch `/api/servers/${serverId}/containers/${containerId}/stats`.
- [ ] **Step 3: Modify `container-detail.tsx`** — add `serverId: string` prop; pass to `<LogViewer serverId={serverId} ...>` and `<StatsView serverId={serverId} ...>`.
- [ ] **Step 4: Update the container detail page (`.../containers/[containerId]/page.tsx` from Task 17) to pass `serverId`.**
- [ ] **Step 5: Typecheck + lint**

Run: `npm run lint && npx tsc --noEmit -p tsconfig.json`

---

### Task 21: Settings → Docker Servers management UI

**Files:**
- Create: `src/app/(app)/settings/servers/page.tsx`, `src/components/servers/server-management.tsx`, `src/components/servers/server-form.tsx`, `src/components/servers/connection-test-result.tsx`
- Modify: `src/app/(app)/settings/page.tsx`

**Interfaces:**
- Produces:
```ts
// server-management.tsx (client) — props { servers: ServerView[]; isAdmin: boolean; currentServerId?: string | null }
// server-form.tsx (client) — props { server?: ServerView | null; onSaved: () => void; onCancel: () => void }
// connection-test-result.tsx (client) — props { result: ConnectionTestResult }
```

- [ ] **Step 1: Create `settings/servers/page.tsx`** (admin-only RSC):
```tsx
import { requirePageAuth } from "@/lib/auth/require";
import { getAuthConfig } from "@/lib/auth/config";
import { getAppDb } from "@/lib/db";
import { listServerViews } from "@/lib/servers/service";
import { canManageServers } from "@/lib/servers/authorization";
import { ServerManagement } from "@/components/servers/server-management";

export const dynamic = "force-dynamic";

export default async function ServerManagementPage() {
  const session = await requirePageAuth();
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  const servers = listServerViews(db);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Docker Servers"
        description="Configure the Docker Engines this installation can monitor"
      />
      {!canManageServers(session.user) && (
        <p className="text-sm text-muted-foreground">Only administrators can manage servers.</p>
      )}
      <ServerManagement servers={servers} isAdmin={canManageServers(session.user)} />
    </div>
  );
}
```
- [ ] **Step 2: Create `ServerManagement`** (client): renders the list (name, connection type, `ServerStatusBadge`, enabled switch, last checked, actions Test / Edit / Disable / Delete) using existing `Table`/`Card`/`Badge`/`Button` components. Admin-only actions are hidden for viewers. Test and Edit open the form / show result. Use `fetchApi` against `/api/servers`, `/api/servers/:id` (PATCH/DELETE), `/api/servers/:id/test`. After any mutation call `router.refresh()`.
- [ ] **Step 3: Create `ConnectionTestResult`** — renders `{ ok: true, server: {...} }` (Docker / API / OS / Arch) or `{ ok: false, error, detail }`.
- [ ] **Step 4: Create `ServerForm`** (client): connection-type `Tabs` (LOCAL_SOCKET / DOCKER_TLS). Fields: Name, Description; LOCAL_SOCKET → Socket path (default `/var/run/docker.sock`); DOCKER_TLS → Host, Port (default 2376), CA / Client cert / Client key `Textarea`s. **Never pre-fill secret fields from `server`**; when editing and `server.credentialConfigured`, show `Configured` and a `Replace` toggle that reveals empty fields. `tlsVerify` `Switch` default ON with a warning box when OFF ("Insecure: TLS certificate verification is disabled."). Buttons: Test Connection → `ConnectionTestResult`; Save (disabled until a test has run for new TLS servers, unless the admin explicitly opts to save without testing via a checkbox); Cancel. On save → `onSaved()` + `router.refresh()`.
- [ ] **Step 5: Add an admin "Docker Servers" entry to `settings/page.tsx`** — a card linking to `/settings/servers`, shown only when `session.user.role === "admin"`.
- [ ] **Step 6: Typecheck + lint**

Run: `npm run lint && npx tsc --noEmit -p tsconfig.json`

---

### Task 22: Environment config + documentation

**Files:**
- Modify: `.env.example`, `README.md`, `docs/IMPLEMENTATION.md`, `docs/AUTH-OPERATIONS.md`
- Create: `docs/MULTI-SERVER.md`

- [ ] **Step 1: Update `.env.example`** — add:
```
# --- Multi-server (V3) ---------------------------------------------------------
# Required to encrypt/decrypt remote Docker server credentials at rest (e.g.
# Docker TLS client keys). Any strong secret works (it is SHA-256 derived).
# Never put a real key in this file.
# DOCKER_MANAGER_CREDENTIAL_KEY=replace-with-a-long-random-secret
```
- [ ] **Step 2: Create `docs/MULTI-SERVER.md`** covering: architecture (factory diagram), connection types (LOCAL_SOCKET, DOCKER_TLS; LEGACY_TCP backward-compat only, insecure — not offered in UI), local Docker config + auto-seed, TLS config (verify on by default; insecure opt-out warning), credential encryption (AES-256-GCM envelope, key derivation, versioning), key rotation procedure (re-encrypt via `saveCredentialBlob` after swapping `DOCKER_MANAGER_CREDENTIAL_KEY`; version field reserved), roles (ADMIN/VIEWER), authorization rules, troubleshooting (key missing → `CREDENTIAL_KEY_MISSING`, disabled server, offline sanitized), security recommendations, and the read-only guarantee (no mutation endpoints; 405 preserved; only `POST /api/servers` and `POST /api/servers/:id/test` are new and DB/read-only).
- [ ] **Step 3: Update `README.md`** — add a Multi-server section linking `docs/MULTI-SERVER.md`, mention `DOCKER_MANAGER_CREDENTIAL_KEY`.
- [ ] **Step 4: Update `docs/IMPLEMENTATION.md`** and `docs/AUTH-OPERATIONS.md` — add V3 sections (tables, env var, server API endpoints, audit events, migration note).

---

### Task 23: Final verification, security audit, secret scan

**Files:** (none expected; fix only real issues found)

- [ ] **Step 1: Full test suite**

Run: `npm run test`
Expected: **all existing tests pass (0 regressions) + new tests pass**. Baseline was 216; expect ≥216 + new (roughly 60–80 more).

- [ ] **Step 2: Lint**

Run: `npm run lint`
Expected: clean.

- [ ] **Step 3: Build**

Run: `npm run build`
Expected: succeeds; route list includes `/api/servers/*` and `/servers/[serverId]/*`; Proxy (Middleware) still detected.

- [ ] **Step 4: `git diff --check`**

Run: `git diff --check`
Expected: no whitespace errors.

- [ ] **Step 5: Secret scan** — search tracked + untracked files, never printing values:

Run:
```bash
grep -rInE "BEGIN (RSA|OPENSSH|EC|DSA) PRIVATE KEY|sk-[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{16}|GOOGLE_CLIENT_SECRET[ =:][^#]|client_secret[=:][^\"'#< ]|DOCKER_MANAGER_CREDENTIAL_KEY=.{8,}" src docs .env.example 2>/dev/null
```
Expected: only placeholders/fixtures (`test-secret`, `your-client-secret`, commented `.env.example` lines, `"secret"` test fixtures). Confirm no real keys in any file.

- [ ] **Step 6: Security audit** — grep the diff for leakage vectors:
```bash
grep -rn "decryptTlsCredentials\|encrypted_payload\|\.key\b\|private_key\|client_secret\|credentialKey" src --include="*.ts" --include="*.tsx"
```
Verify every occurrence is server-side-only (no import chain into a `"use client"` file or into `ServerView`). Specifically confirm `ServerView` has no credential fields, `server-data-routes`/`servers-routes` responses include no PEM, and audit metadata only carries `{server_id, server_name, connection_type, result}`.

- [ ] **Step 7: Read-only audit** — confirm no Docker mutation calls exist:
```bash
grep -rnE "\.(start|stop|restart|kill|remove|exec|pull|push|build|prune|createContainer|createImage|removeImage|removeVolume|removeNetwork)\(" src --include="*.ts"
```
Expected: no matches in new code (docker-provider's read methods `logs`/`stats`/`inspect`/`list*`/`info` are allowed).

- [ ] **Step 8: `git status`** — everything uncommitted on `feature/v3-multi-server`; `.env.local` not staged; no `*.db`/`.next`/`node_modules` staged.

- [ ] **Step 9: Produce the final V3 report** per spec (branch, files, migrations, architecture, connection types, encryption, auth, API, UI, read-only guarantee, security/secret-scan results, isolation test, local Docker test, performance notes, lint/test/build results, known limitations, V3.1 recommendations). Do NOT commit/push/PR.

---

## Self-Review Notes (addressed during authoring)

- **Spec coverage:** every V3 phase maps to a task — migration (1), model/errors (2), encryption (3), credential storage (4), repository (5), audit/config (6), connection configs (7), provider ctor (8), mock seeds (9), factory (10), service incl. resolve/test/sanitize (11), authorization (12), bootstrap/wiring (13), server API + mock-injection proof (14), scoped Docker API + isolation (15), legacy redirects (16), scoped pages (17), selector/topbar/layout/system-info (18), detail/logs/stats (20), management UI (21), env/docs (22), verification/security/secret scan/read-only audit (23).
- **`mock_seed` rules:** internal-only, API cannot set it (Task 14 test asserts `provider_kind`/`mock_seed` ignored), never in `ServerView` (Task 11 `serverView` omits it), never in audit/UI.
- **Type consistency:** `DockerServerRow`/`ServerView`/`DecryptedTlsCredentials`/`ServerCreateInput`/`ServerUpdateInput`/`DockerConnectionConfig`/`DockerEngineOptions` are defined once (Task 2/7) and referenced by exact name throughout; `resolveServerProvider` returns `{ view, provider }` (Tasks 11/15/17 agree); `withServerApi` signature fixed in Task 15.
- **No placeholders:** every task carries real code and an exact run command.