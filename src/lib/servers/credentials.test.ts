import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import {
  saveCredentialBlob,
  getCredentialBlob,
  deleteCredentialBlob,
  hasCredential,
} from "./credentials";

function seedServer(db: ReturnType<typeof openDatabase>, id: string): void {
  db.prepare(
    `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, created_at, updated_at)
     VALUES (?, 'Local', 'LOCAL_SOCKET', 'mock', 1, 'UNKNOWN', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
  ).run(id);
}

describe("credential blob storage", () => {
  it("saves, reads, and detects a credential blob", () => {
    const db = openDatabase(":memory:");
    seedServer(db, "s1");
    expect(hasCredential(db, "s1")).toBe(false);
    saveCredentialBlob(db, "s1", "TLS_PEM", "encrypted-blob", 1);
    expect(hasCredential(db, "s1")).toBe(true);
    const blob = getCredentialBlob(db, "s1");
    expect(blob).not.toBeNull();
    expect(blob?.credential_type).toBe("TLS_PEM");
    expect(blob?.encrypted_payload).toBe("encrypted-blob");
    expect(blob?.key_version).toBe(1);
    db.close();
  });

  it("upserts on conflict and returns null when absent", () => {
    const db = openDatabase(":memory:");
    seedServer(db, "s1");
    expect(getCredentialBlob(db, "missing")).toBeNull();
    saveCredentialBlob(db, "s1", "TLS_PEM", "v1");
    saveCredentialBlob(db, "s1", "TLS_PEM", "v2");
    expect(getCredentialBlob(db, "s1")?.encrypted_payload).toBe("v2");
    db.close();
  });

  it("deletes a blob and reports whether one existed", () => {
    const db = openDatabase(":memory:");
    seedServer(db, "s1");
    expect(deleteCredentialBlob(db, "s1")).toBe(false);
    saveCredentialBlob(db, "s1", "TLS_PEM", "encrypted-blob");
    expect(deleteCredentialBlob(db, "s1")).toBe(true);
    expect(hasCredential(db, "s1")).toBe(false);
    expect(getCredentialBlob(db, "s1")).toBeNull();
    db.close();
  });

  it("cascades when the server row is deleted", () => {
    const db = openDatabase(":memory:");
    seedServer(db, "s1");
    saveCredentialBlob(db, "s1", "TLS_PEM", "encrypted-blob");
    db.prepare("DELETE FROM docker_servers WHERE id = ?").run("s1");
    expect(hasCredential(db, "s1")).toBe(false);
    expect(getCredentialBlob(db, "s1")).toBeNull();
    db.close();
  });
});