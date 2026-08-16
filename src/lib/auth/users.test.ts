import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import {
  countUsers,
  createUser,
  findFirstAdmin,
  findUserByEmail,
  findUserById,
  setPasswordHash,
  updateLastLogin,
} from "./users";

function freshDb(): Database {
  return openDatabase(":memory:");
}

describe("users", () => {
  it("creates and finds a user by email (case-insensitive)", () => {
    const db = freshDb();
    const user = createUser(db, {
      email: "Admin@Example.com",
      passwordHash: "hash",
      role: "admin",
    });
    expect(user.id).toBeTruthy();
    expect(user.email).toBe("admin@example.com");
    expect(user.role).toBe("admin");
    expect(user.disabled).toBe(false);
    expect(countUsers(db)).toBe(1);

    const found = findUserByEmail(db, "ADMIN@EXAMPLE.COM");
    expect(found?.id).toBe(user.id);
    expect(findUserById(db, user.id)?.email).toBe("admin@example.com");
  });

  it("returns null for unknown users", () => {
    const db = freshDb();
    expect(findUserByEmail(db, "nobody@example.com")).toBeNull();
    expect(findUserById(db, "missing")).toBeNull();
  });

  it("updates last login", () => {
    const db = freshDb();
    const user = createUser(db, { email: "a@example.com", passwordHash: "h", role: "admin" });
    expect(user.last_login_at).toBeNull();
    updateLastLogin(db, user.id, new Date("2026-01-02T00:00:00Z"));
    expect(findUserById(db, user.id)?.last_login_at).toBe("2026-01-02T00:00:00.000Z");
  });

  it("replaces the password hash", () => {
    const db = freshDb();
    const user = createUser(db, { email: "a@example.com", passwordHash: "old", role: "admin" });
    setPasswordHash(db, user.id, "new-hash");
    expect(findUserById(db, user.id)?.password_hash).toBe("new-hash");
  });

  it("finds the first admin", () => {
    const db = freshDb();
    const admin = createUser(db, { email: "admin@example.com", passwordHash: "h", role: "admin" });
    createUser(db, { email: "viewer@example.com", passwordHash: "h", role: "viewer" });
    expect(findFirstAdmin(db)?.id).toBe(admin.id);
  });
});