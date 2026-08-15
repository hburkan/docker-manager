import type { Database } from "better-sqlite3";
import { randomUUID } from "node:crypto";

export type UserRole = "admin" | "viewer";

export interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  disabled: boolean;
}

interface UserRecord {
  id: string;
  email: string;
  password_hash: string;
  role: UserRole;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  disabled: number;
}

function toUserRow(row: UserRecord): UserRow {
  return { ...row, disabled: row.disabled === 1 };
}

export function findUserByEmail(db: Database, email: string): UserRow | null {
  const row = db
    .prepare("SELECT * FROM users WHERE email = ? COLLATE NOCASE")
    .get(email.trim().toLowerCase()) as UserRecord | undefined;
  return row ? toUserRow(row) : null;
}

export function findUserById(db: Database, id: string): UserRow | null {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
    | UserRecord
    | undefined;
  return row ? toUserRow(row) : null;
}

export function createUser(
  db: Database,
  opts: { email: string; passwordHash: string; role: UserRole }
): UserRow {
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `INSERT INTO users (id, email, password_hash, role, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, opts.email.trim().toLowerCase(), opts.passwordHash, opts.role, now, now);
  const row = findUserById(db, id);
  if (!row) throw new Error("Failed to create user");
  return row;
}

export function updateLastLogin(db: Database, userId: string, at: Date): void {
  db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(
    at.toISOString(),
    userId
  );
}

export function setPasswordHash(db: Database, userId: string, passwordHash: string): void {
  db.prepare(
    "UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?"
  ).run(passwordHash, new Date().toISOString(), userId);
}

export function countUsers(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM users").get() as { c: number };
  return row.c;
}

export function findFirstAdmin(db: Database): UserRow | null {
  const row = db
    .prepare("SELECT * FROM users WHERE role = 'admin' ORDER BY created_at ASC LIMIT 1")
    .get() as UserRecord | undefined;
  return row ? toUserRow(row) : null;
}