import type { Database } from "better-sqlite3";
import type { AuthConfig } from "@/lib/auth/config";
import type { SessionUser } from "@/lib/auth/sessions";
import { recordAuditEvent } from "@/lib/auth/audit";
import { DockerProviderFactory } from "@/lib/docker/provider-factory";
import { isValidPem } from "@/lib/docker/connections/docker-tls";
import {
  ServerError,
  serverNotFoundError,
  serverDisabledError,
  serverValidationError,
  credentialKeyMissingError,
  credentialsRequiredError,
} from "./errors";
import { encryptCredentialPayload, decryptCredentialPayload } from "./encryption";
import {
  saveCredentialBlob,
  getCredentialBlob,
  deleteCredentialBlob,
  hasCredential,
} from "./credentials";
import {
  createServer as repositoryCreateServer,
  updateServer as repositoryUpdateServer,
  deleteServer as repositoryDeleteServer,
  getServer,
  setServerStatus,
} from "./repository";
import type {
  DockerServerRow,
  ServerView,
  ServerStatus,
  ServerCreateInput,
  ServerUpdateInput,
  ServerConnectionType,
  DecryptedTlsCredentials,
  ServerCredentialInput,
} from "./types";
import type { DockerProvider } from "@/lib/docker/provider";

export interface ConnectionTestResult {
  ok: boolean;
  server?: {
    id: string;
    name: string;
    status: ServerStatus;
    dockerVersion?: string;
    apiVersion?: string | null;
    os?: string | null;
    architecture?: string | null;
  };
  error?: string;
  detail?: string;
}

const VALID_CONNECTION_TYPES = ["LOCAL_SOCKET", "DOCKER_TLS"] as const;

export function serverView(row: DockerServerRow, hasCreds: boolean): ServerView {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    connectionType: row.connection_type,
    socketConfigured: Boolean(row.socket_path),
    host: row.host,
    port: row.port,
    tlsVerify: row.tls_verify === 1,
    enabled: row.enabled === 1,
    status: row.status,
    credentialConfigured: hasCreds,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastCheckedAt: row.last_checked_at,
    lastSuccessAt: row.last_success_at,
    lastError: row.last_error,
  };
}

export function listServerViews(db: Database): ServerView[] {
  return db
    .prepare("SELECT * FROM docker_servers ORDER BY created_at ASC, id ASC")
    .all()
    .map((row) => serverView(row as DockerServerRow, hasCredential(db, (row as DockerServerRow).id)));
}

export function getServerView(db: Database, id: string): ServerView | null {
  const row = getServer(db, id);
  return row ? serverView(row, hasCredential(db, id)) : null;
}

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function validateTlsCredentials(creds: unknown): void {
  if (!isRecord(creds)) {
    throw serverValidationError("TLS credentials must be an object with cert and key PEM values.");
  }
  if (typeof creds.cert !== "string" || !isValidPem(creds.cert)) {
    throw serverValidationError("Client certificate is not a valid PEM.");
  }
  if (typeof creds.key !== "string" || !isValidPem(creds.key)) {
    throw serverValidationError("Client private key is not a valid PEM.");
  }
  if (creds.ca !== undefined && (typeof creds.ca !== "string" || !isValidPem(creds.ca))) {
    throw serverValidationError("CA certificate is not a valid PEM.");
  }
}

function getKey(config: AuthConfig): string {
  if (!config.credentialKey) throw credentialKeyMissingError();
  return config.credentialKey;
}

function saveTlsCredentials(db: Database, config: AuthConfig, serverId: string, creds: ServerCredentialInput): void {
  const envelope = encryptCredentialPayload(getKey(config), creds);
  saveCredentialBlob(db, serverId, "TLS_PEM", envelope);
}

function decryptTlsCredentials(db: Database, config: AuthConfig, serverId: string): DecryptedTlsCredentials {
  const blob = getCredentialBlob(db, serverId);
  if (!blob) throw credentialsRequiredError();
  return decryptCredentialPayload(getKey(config), blob.encrypted_payload) as DecryptedTlsCredentials;
}

function serverAuditMetadata(row: DockerServerRow, result = "ok"): Record<string, string> {
  return {
    server_id: row.id,
    server_name: row.name,
    connection_type: row.connection_type,
    result,
  };
}

export function createServer(
  db: Database,
  config: AuthConfig,
  input: ServerCreateInput,
  opts: { actor: SessionUser }
): ServerView {
  validateServerInput(input);
  if (input.connectionType === "DOCKER_TLS" && !input.credentials) {
    throw serverValidationError("TLS credentials are required.");
  }
  if (input.connectionType === "DOCKER_TLS" && input.credentials) {
    validateTlsCredentials(input.credentials);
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
    metadata: serverAuditMetadata(row),
  });
  return serverView(row, hasCredential(db, row.id));
}

export function updateServer(
  db: Database,
  config: AuthConfig,
  id: string,
  patch: ServerUpdateInput,
  opts: { actor: SessionUser }
): ServerView {
  const existing = getServer(db, id);
  if (!existing) throw serverNotFoundError();
  const input: ServerUpdateInput = patch;
  if (input.connectionType) validateServerInput({ ...input, name: input.name ?? existing.name } as ServerCreateInput);
  const connectionType = (input.connectionType ?? existing.connection_type) as ServerConnectionType;
  if (connectionType === "DOCKER_TLS" && input.credentials) {
    validateTlsCredentials(input.credentials);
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
      metadata: serverAuditMetadata(row),
    });
  }
  recordAuditEvent(db, "SERVER_UPDATED", {
    userId: opts.actor.id,
    metadata: serverAuditMetadata(row),
  });
  return serverView(row, hasCredential(db, id));
}

export function deleteServer(db: Database, id: string, opts: { actor: SessionUser }): void {
  const row = getServer(db, id);
  if (!row) throw serverNotFoundError();
  repositoryDeleteServer(db, id);
  recordAuditEvent(db, "SERVER_DELETED", {
    userId: opts.actor.id,
    metadata: serverAuditMetadata(row),
  });
}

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

export async function resolveServerProvider(
  db: Database,
  config: AuthConfig,
  serverId: string
): Promise<{ view: ServerView; provider: DockerProvider }> {
  const row = getServer(db, serverId);
  if (!row) throw serverNotFoundError();
  if (row.enabled !== 1) throw serverDisabledError();
  let creds: DecryptedTlsCredentials | undefined;
  if (row.connection_type === "DOCKER_TLS") creds = decryptTlsCredentials(db, config, serverId);
  const provider = DockerProviderFactory.create(row, creds);
  return { view: serverView(row, hasCredential(db, serverId)), provider };
}

export async function testConnection(
  db: Database,
  config: AuthConfig,
  id: string,
  opts: { actor: SessionUser; ip?: string }
): Promise<ConnectionTestResult> {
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
      metadata: serverAuditMetadata(row),
    });
    return {
      ok: true,
      server: {
        id,
        name: row.name,
        status: "ONLINE",
        dockerVersion: info.serverVersion,
        apiVersion: info.apiVersion,
        os: info.operatingSystem,
        architecture: info.arch,
      },
    };
  } catch (e) {
    const message = sanitizeConnectionMessage(e);
    setServerStatus(db, id, { status: "ERROR", lastCheckedAt: now, lastError: message });
    recordAuditEvent(db, "SERVER_CONNECTION_FAILED", {
      userId: opts.actor.id,
      metadata: serverAuditMetadata(row, "failed"),
    });
    return { ok: false, error: `Unable to connect to ${row.name}.`, detail: message };
  }
}

export async function testConnectionConfig(
  input: ServerCreateInput
): Promise<ConnectionTestResult> {
  validateServerInput(input);
  if (input.connectionType === "DOCKER_TLS") {
    if (!input.credentials) throw serverValidationError("TLS credentials are required.");
    validateTlsCredentials(input.credentials);
  }

  // Temporary row for the factory, NOT persisted
  const tempRow: DockerServerRow = {
    id: "temp",
    name: input.name,
    description: input.description || null,
    connection_type: input.connectionType,
    provider_kind: "docker", // Strictly docker provider for config tests
    socket_path: input.connectionType === "LOCAL_SOCKET" ? (input.socketPath || "/var/run/docker.sock") : null,
    host: input.connectionType === "DOCKER_TLS" ? input.host || null : null,
    port: input.connectionType === "DOCKER_TLS" ? (input.port ?? 2376) : null,
    tls_verify: input.tlsVerify !== false ? 1 : 0,
    enabled: 1,
    status: "ONLINE",
    mock_seed: null,
    created_at: "",
    updated_at: "",
    last_checked_at: null,
    last_success_at: null,
    last_error: null,
  };

  const provider = DockerProviderFactory.create(tempRow, input.credentials || undefined);

  try {
    const info = await provider.getSystemInfo();
    return {
      ok: true,
      server: {
        id: "new",
        name: input.name,
        status: "ONLINE",
        dockerVersion: info.serverVersion,
        apiVersion: info.apiVersion,
        os: info.operatingSystem,
        architecture: info.arch,
      },
    };
  } catch (e) {
    const message = sanitizeConnectionMessage(e);
    return { ok: false, error: `Unable to connect to ${input.name}.`, detail: message };
  }
}

export type { ServerError };