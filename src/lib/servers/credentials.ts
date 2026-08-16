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