import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDatabase, migrate } from "./index";

describe("database layer", () => {
  it("creates the expected tables on a fresh in-memory database", () => {
    const db = openDatabase(":memory:");
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all() as { name: string }[];
    const names = tables.map((t) => t.name);
    expect(names).toContain("users");
    expect(names).toContain("sessions");
    expect(names).toContain("audit_logs");
    expect(names).toContain("user_identities");
    expect(names).toContain("schema_migrations");
  });

  it("records applied migrations exactly once", () => {
    const db = openDatabase(":memory:");
    const rows = db.prepare("SELECT id, name FROM schema_migrations ORDER BY id").all() as {
      id: number;
      name: string;
    }[];
    expect(rows).toHaveLength(2);
    expect(rows[0].name).toBe("initial-auth-schema");
    expect(rows[1].name).toBe("google-identities");
  });

  it("is idempotent when migrations run again", () => {
    const db = openDatabase(":memory:");
    migrate(db);
    migrate(db);
    const count = db
      .prepare("SELECT COUNT(*) AS c FROM schema_migrations")
      .get() as { c: number };
    expect(count.c).toBe(2);
  });

  it("persists to a file on disk and re-opens cleanly", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dm-db-"));
    const file = path.join(dir, "test.db");
    const db = openDatabase(file);
    db.prepare(
      "INSERT INTO users (id, email, password_hash, role, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).run("u1", "admin@example.com", "hash", "admin", "2026-01-01", "2026-01-01");
    db.close();

    const reopened = openDatabase(file);
    const user = reopened
      .prepare("SELECT email FROM users WHERE id = ?")
      .get("u1") as { email: string };
    expect(user.email).toBe("admin@example.com");
    reopened.close();
  });
});