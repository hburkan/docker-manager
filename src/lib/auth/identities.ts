import type { Database } from "better-sqlite3";
import { randomUUID } from "node:crypto";

export interface UserIdentityRow {
  id: string;
  user_id: string;
  provider: string;
  provider_subject: string;
  provider_email: string;
  created_at: string;
  updated_at: string;
}

interface IdentityRecord {
  id: string;
  user_id: string;
  provider: string;
  provider_subject: string;
  provider_email: string;
  created_at: string;
  updated_at: string;
}

export function findIdentity(
  db: Database,
  provider: string,
  subject: string
): UserIdentityRow | null {
  const row = db
    .prepare(
      "SELECT * FROM user_identities WHERE provider = ? AND provider_subject = ?"
    )
    .get(provider, subject) as IdentityRecord | undefined;
  return row ?? null;
}

export function countIdentities(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM user_identities").get() as { c: number };
  return row.c;
}

export function linkIdentity(
  db: Database,
  userId: string,
  provider: string,
  subject: string,
  email: string
): UserIdentityRow {
  const existing = findIdentity(db, provider, subject);
  if (existing) return existing;
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare(
    `INSERT INTO user_identities (id, user_id, provider, provider_subject, provider_email, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(id, userId, provider, subject, email, now, now);
  const row = findIdentity(db, provider, subject);
  if (!row) throw new Error("Failed to create identity");
  return row;
}