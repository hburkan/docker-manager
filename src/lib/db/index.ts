import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";

export interface Migration {
  id: number;
  name: string;
  up: string;
}

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: "initial-auth-schema",
    up: `
      CREATE TABLE IF NOT EXISTS users (
        id            TEXT PRIMARY KEY,
        email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
        password_hash TEXT NOT NULL,
        role          TEXT NOT NULL DEFAULT 'viewer' CHECK (role IN ('admin','viewer')),
        created_at    TEXT NOT NULL,
        updated_at    TEXT NOT NULL,
        last_login_at TEXT,
        disabled      INTEGER NOT NULL DEFAULT 0 CHECK (disabled IN (0,1))
      );

      CREATE TABLE IF NOT EXISTS sessions (
        id           TEXT PRIMARY KEY,
        user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash   TEXT NOT NULL UNIQUE,
        created_at   TEXT NOT NULL,
        expires_at   TEXT NOT NULL,
        last_seen_at TEXT NOT NULL,
        ip_hash      TEXT,
        user_agent   TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
      CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

      CREATE TABLE IF NOT EXISTS audit_logs (
        id         INTEGER PRIMARY KEY AUTOINCREMENT,
        event      TEXT NOT NULL,
        user_id    TEXT,
        created_at TEXT NOT NULL,
        metadata   TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_audit_event ON audit_logs(event);
    `,
  },
  {
    id: 2,
    name: "google-identities",
    up: `
      CREATE TABLE IF NOT EXISTS user_identities (
        id               TEXT PRIMARY KEY,
        user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        provider         TEXT NOT NULL,
        provider_subject TEXT NOT NULL,
        provider_email   TEXT NOT NULL,
        created_at       TEXT NOT NULL,
        updated_at       TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_user_identities_provider_subject
        ON user_identities(provider, provider_subject);
      CREATE INDEX IF NOT EXISTS idx_user_identities_user ON user_identities(user_id);
    `,
  },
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
];

export function migrate(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id         INTEGER PRIMARY KEY,
      name       TEXT NOT NULL UNIQUE,
      applied_at TEXT NOT NULL
    );
  `);

  const apply = db.transaction((migration: Migration) => {
    db.exec(migration.up);
    db.prepare("INSERT INTO schema_migrations (id, name, applied_at) VALUES (?, ?, ?)").run(
      migration.id,
      migration.name,
      new Date().toISOString()
    );
  });

  for (const migration of MIGRATIONS) {
    const applied = db
      .prepare("SELECT id FROM schema_migrations WHERE id = ?")
      .get(migration.id);
    if (!applied) {
      apply(migration);
    }
  }
}

export function openDatabase(dbPath: string): Database.Database {
  if (dbPath !== ":memory:") {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const db = new Database(dbPath);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  migrate(db);
  return db;
}

export const defaultDbPath = path.resolve(process.cwd(), "data", "docker-manager.db");

let cachedDb: Database.Database | null = null;

export function getAppDb(dbPath: string = defaultDbPath): Database.Database {
  if (!cachedDb) {
    cachedDb = openDatabase(dbPath);
  }
  return cachedDb;
}

export function resetAppDb(): void {
  if (cachedDb) {
    cachedDb.close();
    cachedDb = null;
  }
}