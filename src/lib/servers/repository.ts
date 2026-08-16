import { randomUUID } from "node:crypto";
import type { Database } from "better-sqlite3";
import type {
  DockerServerRow,
  ServerConnectionType,
  ServerProviderKind,
  ServerStatus,
} from "./types";

export interface CreateServerInput {
  name: string;
  connectionType: ServerConnectionType;
  providerKind: ServerProviderKind;
  description?: string | null;
  socketPath?: string;
  host?: string;
  port?: number;
  tlsVerify?: boolean;
  enabled?: boolean;
  mockSeed?: string | null;
  status?: ServerStatus;
}

export interface ServerStatusPatch {
  status: ServerStatus;
  lastCheckedAt?: string;
  lastSuccessAt?: string;
  lastError?: string | null;
}

const SERVER_COLUMNS = `id, name, description, connection_type, provider_kind,
  socket_path, host, port, tls_verify, enabled, status, mock_seed,
  created_at, updated_at, last_checked_at, last_success_at, last_error`;

function toRow(row: unknown): DockerServerRow {
  return row as DockerServerRow;
}

export function listServers(db: Database): DockerServerRow[] {
  return (db
    .prepare(`SELECT ${SERVER_COLUMNS} FROM docker_servers ORDER BY created_at ASC, id ASC`)
    .all() as unknown[]).map(toRow);
}

export function getServer(db: Database, id: string): DockerServerRow | null {
  const row = db.prepare(`SELECT ${SERVER_COLUMNS} FROM docker_servers WHERE id = ?`).get(id);
  return row ? toRow(row) : null;
}

export function createServer(db: Database, input: CreateServerInput): DockerServerRow {
  const now = new Date().toISOString();
  const id = randomUUID();
  const row = {
    id,
    name: input.name,
    description: input.description ?? null,
    connection_type: input.connectionType,
    provider_kind: input.providerKind,
    socket_path: input.socketPath ?? null,
    host: input.host ?? null,
    port: input.port ?? null,
    tls_verify: input.tlsVerify === false ? 0 : 1,
    enabled: input.enabled === false ? 0 : 1,
    status: input.status ?? "UNKNOWN",
    mock_seed: input.mockSeed ?? null,
    created_at: now,
    updated_at: now,
    last_checked_at: null,
    last_success_at: null,
    last_error: null,
  };
  db.prepare(
    `INSERT INTO docker_servers (${SERVER_COLUMNS})
     VALUES (@id, @name, @description, @connection_type, @provider_kind,
       @socket_path, @host, @port, @tls_verify, @enabled, @status, @mock_seed,
       @created_at, @updated_at, @last_checked_at, @last_success_at, @last_error)`
  ).run(row);
  return toRow(row);
}

export interface UpdateServerPatch {
  name?: string;
  description?: string | null;
  connectionType?: ServerConnectionType;
  providerKind?: ServerProviderKind;
  socketPath?: string | null;
  host?: string | null;
  port?: number | null;
  tlsVerify?: boolean;
  enabled?: boolean;
  status?: ServerStatus;
  mockSeed?: string | null;
}

export function updateServer(db: Database, id: string, patch: UpdateServerPatch): DockerServerRow | null {
  const existing = getServer(db, id);
  if (!existing) return null;
  const now = new Date().toISOString();
  const merged: DockerServerRow = {
    ...existing,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.connectionType !== undefined ? { connection_type: patch.connectionType } : {}),
    ...(patch.providerKind !== undefined ? { provider_kind: patch.providerKind } : {}),
    ...(patch.socketPath !== undefined ? { socket_path: patch.socketPath } : {}),
    ...(patch.host !== undefined ? { host: patch.host } : {}),
    ...(patch.port !== undefined ? { port: patch.port } : {}),
    ...(patch.tlsVerify !== undefined ? { tls_verify: patch.tlsVerify ? 1 : 0 } : {}),
    ...(patch.enabled !== undefined ? { enabled: patch.enabled ? 1 : 0 } : {}),
    ...(patch.status !== undefined ? { status: patch.status } : {}),
    ...(patch.mockSeed !== undefined ? { mock_seed: patch.mockSeed } : {}),
    updated_at: now,
  };
  db.prepare(
    `UPDATE docker_servers SET
       name = @name, description = @description, connection_type = @connection_type,
       provider_kind = @provider_kind, socket_path = @socket_path, host = @host,
       port = @port, tls_verify = @tls_verify, enabled = @enabled, status = @status,
       mock_seed = @mock_seed, updated_at = @updated_at
     WHERE id = @id`
  ).run(merged);
  return toRow(getServer(db, id));
}

export function deleteServer(db: Database, id: string): boolean {
  return db.prepare("DELETE FROM docker_servers WHERE id = ?").run(id).changes > 0;
}

export function setServerStatus(db: Database, id: string, patch: ServerStatusPatch): void {
  db.prepare(
    `UPDATE docker_servers SET
       status = @status,
       last_checked_at = COALESCE(@lastCheckedAt, last_checked_at),
       last_success_at = COALESCE(@lastSuccessAt, last_success_at),
       last_error = @lastError
     WHERE id = @id`
  ).run({
    id,
    status: patch.status,
    lastCheckedAt: patch.lastCheckedAt ?? null,
    lastSuccessAt: patch.lastSuccessAt ?? null,
    lastError: patch.lastError === undefined ? null : patch.lastError,
  });
}

export function getDefaultServer(db: Database): DockerServerRow | null {
  const row = db
    .prepare(
      `SELECT ${SERVER_COLUMNS} FROM docker_servers WHERE enabled = 1 ORDER BY created_at ASC, id ASC LIMIT 1`
    )
    .get();
  return row ? toRow(row) : null;
}

export function countServers(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM docker_servers").get() as { c: number };
  return row.c;
}