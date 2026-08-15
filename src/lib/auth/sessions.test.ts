import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { createUser } from "./users";
import {
  countSessions,
  createSession,
  deleteSession,
  deleteUserSessions,
  getSessionUser,
  ipHash,
} from "./sessions";

const TTL = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-01-01T00:00:00Z");

function freshDb(): Database {
  const db = openDatabase(":memory:");
  const admin = createUser(db, { email: "admin@example.com", passwordHash: "hash", role: "admin" });
  (db as Database & { adminId?: string }).adminId = admin.id;
  return db;
}

function adminId(db: Database): string {
  return (db as Database & { adminId: string }).adminId;
}

describe("sessions", () => {
  it("creates a session and validates it roundtrip", () => {
    const db = freshDb();
    const { token } = createSession(db, adminId(db), { now: NOW });
    expect(countSessions(db)).toBe(1);
    const result = getSessionUser(db, token, { now: NOW + 1000 });
    expect(result?.user.email).toBe("admin@example.com");
    expect(result?.user.role).toBe("admin");
    expect(result?.sessionId).toBeTruthy();
  });

  it("never stores the raw token", () => {
    const db = freshDb();
    const { token } = createSession(db, adminId(db), { now: NOW });
    const row = db.prepare("SELECT token_hash FROM sessions").get() as { token_hash: string };
    expect(row.token_hash).not.toBe(token);
    expect(row.token_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects an unknown token", () => {
    const db = freshDb();
    expect(getSessionUser(db, "not-a-real-token", { now: NOW })).toBeNull();
  });

  it("rejects an expired session and removes it", () => {
    const db = freshDb();
    const { token } = createSession(db, adminId(db), { now: NOW });
    expect(getSessionUser(db, token, { now: NOW + TTL + 1000 })).toBeNull();
    expect(countSessions(db)).toBe(0);
  });

  it("rejects malformed/empty tokens", () => {
    const db = freshDb();
    expect(getSessionUser(db, "", { now: NOW })).toBeNull();
    expect(getSessionUser(db, null, { now: NOW })).toBeNull();
    expect(getSessionUser(db, undefined, { now: NOW })).toBeNull();
  });

  it("rejects a disabled user's session", () => {
    const db = openDatabase(":memory:");
    const user = createUser(db, { email: "a@example.com", passwordHash: "h", role: "viewer" });
    const { token } = createSession(db, user.id, { now: NOW });
    db.prepare("UPDATE users SET disabled = 1 WHERE id = ?").run(user.id);
    expect(getSessionUser(db, token, { now: NOW + 1000 })).toBeNull();
  });

  it("slides expiry when more than half the TTL has elapsed", () => {
    const db = freshDb();
    const { token } = createSession(db, adminId(db), { now: NOW });
    const result = getSessionUser(db, token, { now: NOW + TTL / 2 + 1000 });
    expect(result).not.toBeNull();
    const row = db.prepare("SELECT expires_at FROM sessions").get() as { expires_at: string };
    expect(Date.parse(row.expires_at)).toBeGreaterThan(NOW + TTL);
  });

  it("does not slide when plenty of time remains", () => {
    const db = freshDb();
    const { token } = createSession(db, adminId(db), { now: NOW });
    getSessionUser(db, token, { now: NOW + 1000 });
    const row = db.prepare("SELECT expires_at FROM sessions").get() as { expires_at: string };
    expect(Date.parse(row.expires_at)).toBe(NOW + TTL);
  });

  it("deleteSession invalidates the session", () => {
    const db = freshDb();
    const { token } = createSession(db, adminId(db), { now: NOW });
    expect(deleteSession(db, token)).toBe(true);
    expect(getSessionUser(db, token, { now: NOW + 1000 })).toBeNull();
    expect(deleteSession(db, token)).toBe(false);
  });

  it("deleteUserSessions removes all sessions for a user", () => {
    const db = freshDb();
    createSession(db, adminId(db), { now: NOW });
    createSession(db, adminId(db), { now: NOW });
    expect(deleteUserSessions(db, adminId(db))).toBe(2);
    expect(countSessions(db)).toBe(0);
  });

  it("ipHash hashes or nulls the ip", () => {
    expect(ipHash("127.0.0.1")).toMatch(/^[0-9a-f]{64}$/);
    expect(ipHash(undefined)).toBeNull();
    expect(ipHash("")).toBeNull();
  });
});