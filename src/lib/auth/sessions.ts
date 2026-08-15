import type { Database } from "better-sqlite3";
import { createHash, randomUUID } from "node:crypto";
import { findUserById, type UserRow } from "./users";
import { generateSessionToken, hashToken } from "./tokens";

export interface SessionUser {
  id: string;
  email: string;
  role: "admin" | "viewer";
}

export interface SessionResult {
  user: SessionUser;
  sessionId: string;
}

interface SessionRecord {
  id: string;
  user_id: string;
  token_hash: string;
  created_at: string;
  expires_at: string;
  last_seen_at: string;
  ip_hash: string | null;
  user_agent: string | null;
}

export function ipHash(ip: string | undefined): string | null {
  if (!ip) return null;
  return createHash("sha256").update(ip).digest("hex");
}

export function createSession(
  db: Database,
  userId: string,
  opts: { ip?: string; userAgent?: string; ttlMs?: number; now?: number } = {}
): { token: string; expiresAt: Date } {
  const nowMs = opts.now ?? Date.now();
  const ttl = opts.ttlMs ?? 24 * 60 * 60 * 1000;
  const token = generateSessionToken();
  const id = randomUUID();
  db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, last_seen_at, ip_hash, user_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    hashToken(token),
    new Date(nowMs).toISOString(),
    new Date(nowMs + ttl).toISOString(),
    new Date(nowMs).toISOString(),
    ipHash(opts.ip),
    opts.userAgent?.slice(0, 512) ?? null
  );
  return { token, expiresAt: new Date(nowMs + ttl) };
}

export function getSessionUser(
  db: Database,
  token: string | null | undefined,
  opts: { ttlMs?: number; now?: number } = {}
): SessionResult | null {
  if (!token) return null;
  const nowMs = opts.now ?? Date.now();
  const ttl = opts.ttlMs ?? 24 * 60 * 60 * 1000;

  const session = db
    .prepare("SELECT * FROM sessions WHERE token_hash = ?")
    .get(hashToken(token)) as SessionRecord | undefined;
  if (!session) return null;

  const expiresMs = Date.parse(session.expires_at);
  if (!Number.isFinite(expiresMs) || expiresMs <= nowMs) {
    db.prepare("DELETE FROM sessions WHERE id = ?").run(session.id);
    return null;
  }

  const user = findUserById(db, session.user_id);
  if (!user || user.disabled) return null;

  const remaining = expiresMs - nowMs;
  const shouldSlide = remaining < ttl / 2;
  const newExpires = shouldSlide ? new Date(nowMs + ttl).toISOString() : session.expires_at;
  db.prepare(
    "UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE id = ?"
  ).run(new Date(nowMs).toISOString(), newExpires, session.id);

  return {
    user: { id: user.id, email: user.email, role: user.role },
    sessionId: session.id,
  };
}

export function deleteSession(db: Database, token: string | null | undefined): boolean {
  if (!token) return false;
  const result = db
    .prepare("DELETE FROM sessions WHERE token_hash = ?")
    .run(hashToken(token));
  return result.changes > 0;
}

export function deleteUserSessions(db: Database, userId: string): number {
  const result = db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId);
  return result.changes;
}

export function countSessions(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM sessions").get() as { c: number };
  return row.c;
}

export function userFromRow(user: UserRow): SessionUser {
  return { id: user.id, email: user.email, role: user.role };
}