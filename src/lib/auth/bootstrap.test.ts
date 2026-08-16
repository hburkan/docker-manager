import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { AdminBootstrapError, ensureAdminUser } from "./bootstrap";
import { getAuthConfig } from "./config";
import { countUsers, findUserByEmail } from "./users";

function freshDb(): Database {
  return openDatabase(":memory:");
}

function configWith(email: string | null, password: string | null) {
  return getAuthConfig({
    DOCKER_MANAGER_ADMIN_EMAIL: email ?? "",
    DOCKER_MANAGER_ADMIN_PASSWORD: password ?? "",
  } as unknown as NodeJS.ProcessEnv);
}

describe("ensureAdminUser", () => {
  it("creates the admin from bootstrap env vars on first startup", async () => {
    const db = freshDb();
    const result = await ensureAdminUser(
      db,
      configWith("admin@example.com", "a-long-passphrase")
    );
    expect(result.created).toBe(true);
    expect(result.email).toBe("admin@example.com");
    expect(countUsers(db)).toBe(1);
    const user = findUserByEmail(db, "admin@example.com");
    expect(user?.role).toBe("admin");
    expect(user?.password_hash).not.toContain("a-long-passphrase");
    expect(user?.password_hash).toMatch(/^\$argon2id\$/);
    const audit = db.prepare("SELECT event FROM audit_logs").all() as { event: string }[];
    expect(audit.map((a) => a.event)).toContain("ADMIN_BOOTSTRAPPED");
  });

  it("does nothing once an admin already exists (env change is ignored)", async () => {
    const db = freshDb();
    await ensureAdminUser(db, configWith("admin@example.com", "a-long-passphrase"));
    const before = findUserByEmail(db, "admin@example.com")?.password_hash;

    const result = await ensureAdminUser(
      db,
      configWith("admin@example.com", "a-different-long-passphrase")
    );
    expect(result.created).toBe(false);
    expect(countUsers(db)).toBe(1);
    expect(findUserByEmail(db, "admin@example.com")?.password_hash).toBe(before);
  });

  it("fails clearly when bootstrap env vars are missing", async () => {
    const db = freshDb();
    await expect(ensureAdminUser(db, configWith(null, null))).rejects.toThrow(
      AdminBootstrapError
    );
    await expect(
      ensureAdminUser(db, configWith("admin@example.com", null))
    ).rejects.toThrow(/DOCKER_MANAGER_ADMIN_PASSWORD/);
    expect(countUsers(db)).toBe(0);
  });

  it("never creates a default or hardcoded password", async () => {
    const db = freshDb();
    await expect(ensureAdminUser(db, configWith(null, null))).rejects.toThrow(
      /default password is never created/i
    );
    expect(countUsers(db)).toBe(0);
  });

  it("rejects a too-short bootstrap password", async () => {
    const db = freshDb();
    await expect(
      ensureAdminUser(db, configWith("admin@example.com", "short"))
    ).rejects.toThrow(/too short/);
    expect(countUsers(db)).toBe(0);
  });
});