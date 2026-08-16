import { afterEach, describe, expect, it, vi } from "vitest";
import { openDatabase } from "@/lib/db";
import { ensureDefaultServer } from "./bootstrap";
import { getServer, countServers } from "./repository";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("ensureDefaultServer", () => {
  it("seeds a mock LOCAL_SOCKET Local Docker when provider is unset", () => {
    const db = openDatabase(":memory:");
    const row = ensureDefaultServer(db);
    expect(row?.name).toBe("Local Docker");
    expect(row?.connection_type).toBe("LOCAL_SOCKET");
    expect(row?.provider_kind).toBe("mock");
    expect(countServers(db)).toBe(1);
    const again = ensureDefaultServer(db);
    expect(again?.id).toBe(row?.id);
    expect(countServers(db)).toBe(1);
    db.close();
  });

  it("seeds a docker LOCAL_SOCKET from DOCKER_SOCKET_PATH", () => {
    vi.stubEnv("DOCKER_PROVIDER", "docker");
    vi.stubEnv("DOCKER_SOCKET_PATH", "/tmp/x.sock");
    vi.stubEnv("DOCKER_HOST", "");
    const db = openDatabase(":memory:");
    const row = ensureDefaultServer(db);
    expect(row?.provider_kind).toBe("docker");
    expect(row?.connection_type).toBe("LOCAL_SOCKET");
    expect(row?.socket_path).toBe("/tmp/x.sock");
    db.close();
  });

  it("seeds a docker LEGACY_TCP from DOCKER_HOST", () => {
    vi.stubEnv("DOCKER_PROVIDER", "docker");
    vi.stubEnv("DOCKER_HOST", "10.0.0.5");
    vi.stubEnv("DOCKER_PORT", "2375");
    vi.stubEnv("DOCKER_SOCKET_PATH", "");
    const db = openDatabase(":memory:");
    const row = ensureDefaultServer(db);
    expect(row?.provider_kind).toBe("docker");
    expect(row?.connection_type).toBe("LEGACY_TCP");
    expect(row?.host).toBe("10.0.0.5");
    expect(row?.port).toBe(2375);
    db.close();
  });

  it("does not seed when servers already exist", () => {
    const db = openDatabase(":memory:");
    db.prepare(
      `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, created_at, updated_at)
       VALUES ('existing', 'Existing', 'LOCAL_SOCKET', 'mock', 1, 'UNKNOWN', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    ).run();
    const row = ensureDefaultServer(db);
    expect(row?.id).toBe("existing");
    expect(countServers(db)).toBe(1);
    expect(getServer(db, "existing")).not.toBeNull();
    db.close();
  });
});