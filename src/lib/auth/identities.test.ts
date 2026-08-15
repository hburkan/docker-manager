import { beforeEach, describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { createUser } from "./users";
import { hashPassword } from "./password";
import { countIdentities, findIdentity, linkIdentity } from "./identities";

let db: Database;

beforeEach(() => {
  db = openDatabase(":memory:");
});

async function seedUser(email: string): Promise<string> {
  const user = createUser(db, {
    email,
    passwordHash: await hashPassword("a long enough password"),
    role: "viewer",
  });
  return user.id;
}

describe("identities", () => {
  it("links a provider identity to a user", async () => {
    const userId = await seedUser("alice@example.com");
    const identity = linkIdentity(db, userId, "google", "sub-123", "alice@example.com");

    expect(identity.user_id).toBe(userId);
    expect(identity.provider).toBe("google");
    expect(identity.provider_subject).toBe("sub-123");
    expect(identity.provider_email).toBe("alice@example.com");
    expect(countIdentities(db)).toBe(1);
  });

  it("is idempotent for the same provider+subject", async () => {
    const userId = await seedUser("alice@example.com");
    linkIdentity(db, userId, "google", "sub-123", "alice@example.com");
    const again = linkIdentity(db, userId, "google", "sub-123", "alice@example.com");

    expect(countIdentities(db)).toBe(1);
    expect(again.user_id).toBe(userId);
  });

  it("returns null when no identity matches", () => {
    expect(findIdentity(db, "google", "nope")).toBeNull();
  });

  it("enforces the provider+subject unique index at the database level", async () => {
    const a = await seedUser("alice@example.com");
    const b = await seedUser("bob@example.com");
    const now = new Date().toISOString();
    db.prepare(
      "INSERT INTO user_identities (id, user_id, provider, provider_subject, provider_email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).run("i1", a, "google", "sub-123", "alice@example.com", now, now);
    expect(() =>
      db
        .prepare(
          "INSERT INTO user_identities (id, user_id, provider, provider_subject, provider_email, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
        )
        .run("i2", b, "google", "sub-123", "bob@example.com", now, now)
    ).toThrow();
  });
});