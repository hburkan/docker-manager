import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import {
  listServers,
  getServer,
  createServer,
  updateServer,
  deleteServer,
  setServerStatus,
  getDefaultServer,
  countServers,
} from "./repository";
import type { DockerServerRow } from "./types";

function seedBase(db: ReturnType<typeof openDatabase>): void {
  db.prepare(
    `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, created_at, updated_at)
     VALUES ('s1', 'Existing', 'LOCAL_SOCKET', 'mock', 1, 'UNKNOWN', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
  ).run();
}

describe("server repository", () => {
  it("creates a row with defaults and reads it back", () => {
    const db = openDatabase(":memory:");
    const row = createServer(db, {
      name: "Prod",
      connectionType: "LOCAL_SOCKET",
      providerKind: "mock",
    });
    expect(row.id).toBeTruthy();
    expect(row.name).toBe("Prod");
    expect(row.connection_type).toBe("LOCAL_SOCKET");
    expect(row.provider_kind).toBe("mock");
    expect(row.status).toBe("UNKNOWN");
    expect(row.tls_verify).toBe(1);
    expect(row.enabled).toBe(1);
    expect(row.created_at).toBeTruthy();
    expect(row.updated_at).toBeTruthy();
    const fetched = getServer(db, row.id);
    expect(fetched?.id).toBe(row.id);
    expect(listServers(db)).toHaveLength(1);
    expect(countServers(db)).toBe(1);
    db.close();
  });

  it("updates fields and returns the updated row", () => {
    const db = openDatabase(":memory:");
    seedBase(db);
    const updated = updateServer(db, "s1", {
      name: "Renamed",
      enabled: false,
      tlsVerify: false,
    });
    expect(updated?.name).toBe("Renamed");
    expect(updated?.enabled).toBe(0);
    expect(updated?.tls_verify).toBe(0);
    expect(updateServer(db, "missing", { name: "X" })).toBeNull();
    db.close();
  });

  it("setServerStatus writes timestamps and clears/sets last_error", () => {
    const db = openDatabase(":memory:");
    seedBase(db);
    const now = "2026-05-01T00:00:00Z";
    setServerStatus(db, "s1", { status: "ONLINE", lastCheckedAt: now, lastSuccessAt: now, lastError: null });
    let row = getServer(db, "s1") as DockerServerRow;
    expect(row.status).toBe("ONLINE");
    expect(row.last_checked_at).toBe(now);
    expect(row.last_success_at).toBe(now);
    expect(row.last_error).toBeNull();
    setServerStatus(db, "s1", { status: "ERROR", lastCheckedAt: now, lastError: "boom" });
    row = getServer(db, "s1") as DockerServerRow;
    expect(row.status).toBe("ERROR");
    expect(row.last_error).toBe("boom");
    expect(row.last_success_at).toBe(now);
    db.close();
  });

  it("deletes a row and reports whether it existed", () => {
    const db = openDatabase(":memory:");
    seedBase(db);
    expect(deleteServer(db, "s1")).toBe(true);
    expect(getServer(db, "s1")).toBeNull();
    expect(countServers(db)).toBe(0);
    expect(deleteServer(db, "s1")).toBe(false);
    db.close();
  });

  it("getDefaultServer returns the oldest enabled server", () => {
    const db = openDatabase(":memory:");
    createServer(db, {
      name: "First",
      connectionType: "LOCAL_SOCKET",
      providerKind: "mock",
      enabled: false,
    });
    const second = createServer(db, {
      name: "Second",
      connectionType: "LOCAL_SOCKET",
      providerKind: "mock",
    });
    expect(getDefaultServer(db)?.id).toBe(second.id);
    expect(getDefaultServer(db)?.name).toBe("Second");
    db.close();
  });

  it("returns null default when no servers exist", () => {
    const db = openDatabase(":memory:");
    expect(getDefaultServer(db)).toBeNull();
    db.close();
  });
});