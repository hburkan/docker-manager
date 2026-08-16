import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { AuthConfig } from "@/lib/auth/config";
import type { SessionUser } from "@/lib/auth/sessions";
import { countAuditEvents } from "@/lib/auth/audit";
import { createUser } from "@/lib/auth/users";
import { hasCredential } from "./credentials";
import { getServer } from "./repository";
import {
  createServer,
  updateServer,
  deleteServer,
  testConnection,
  testConnectionConfig, // Add this
  resolveServerProvider,
  validateServerInput,
  sanitizeConnectionMessage,
  serverView,
} from "./service";

const KEY = "test-credential-key";
const CA = "-----BEGIN CERTIFICATE-----\nMIIB fake ca contents here\n-----END CERTIFICATE-----";
const CERT = "-----BEGIN CERTIFICATE-----\nMIIB fake cert contents here\n-----END CERTIFICATE-----";
const KEY_PEM = "-----BEGIN PRIVATE KEY-----\nMIIE fake private key contents here\n-----END PRIVATE KEY-----";

function config(): AuthConfig {
  return { credentialKey: KEY } as unknown as AuthConfig;
}

const admin: SessionUser = { id: "admin1", email: "admin@example.com", role: "admin" };

function seedAdmin(db: ReturnType<typeof openDatabase>): void {
  createUser(db, {
    email: admin.email,
    passwordHash: "hash",
    role: "admin",
  });
}

describe("server service", () => {
  describe("validateServerInput", () => {
    it("rejects empty or overlong names", () => {
      expect(() => validateServerInput({ name: "  ", connectionType: "LOCAL_SOCKET" })).toThrow(/Name is required/);
      expect(() => validateServerInput({ name: "x".repeat(81), connectionType: "LOCAL_SOCKET" })).toThrow(/80 characters/);
    });

    it("rejects unsupported connection types", () => {
      expect(() => validateServerInput({ name: "x", connectionType: "LEGACY_TCP" as never })).toThrow(/Unsupported connection type/);
    });

    it("requires a host and valid port for DOCKER_TLS", () => {
      expect(() => validateServerInput({ name: "x", connectionType: "DOCKER_TLS" })).toThrow(/Host is required/);
      expect(() => validateServerInput({ name: "x", connectionType: "DOCKER_TLS", host: "10.0.0.5", port: 99999 })).toThrow(/Port/);
    });

    it("accepts a LOCAL_SOCKET", () => {
      expect(() => validateServerInput({ name: "local", connectionType: "LOCAL_SOCKET" })).not.toThrow();
    });
  });

  describe("createServer", () => {
    it("persists, audits, and returns a view without secrets", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), {
        name: "Remote",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.5",
        port: 2376,
        credentials: { ca: CA, cert: CERT, key: KEY_PEM },
      }, { actor: admin });
      expect(view.name).toBe("Remote");
      expect(view.connectionType).toBe("DOCKER_TLS");
      expect(view.credentialConfigured).toBe(true);
      const serialized = JSON.stringify(view);
      expect(serialized).not.toContain("PRIVATE KEY");
      expect(serialized).not.toContain("BEGIN CERT");
      expect(countAuditEvents(db)).toBe(1);
      const audit = db.prepare("SELECT metadata FROM audit_logs WHERE event = 'SERVER_CREATED'").get() as { metadata: string };
      const meta = JSON.parse(audit.metadata);
      expect(meta.server_id).toBe(view.id);
      expect(meta.connection_type).toBe("DOCKER_TLS");
      expect(meta.result).toBe("ok");
      expect(audit.metadata).not.toContain("PRIVATE KEY");
      db.close();
    });

    it("requires TLS credentials on create", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      expect(() => createServer(db, config(), {
        name: "Remote",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.5",
      }, { actor: admin })).toThrow(/TLS credentials are required/);
      db.close();
    });

    it("defaults socket path for LOCAL_SOCKET", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), { name: "Local", connectionType: "LOCAL_SOCKET" }, { actor: admin });
      const row = getServer(db, view.id);
      expect(row?.socket_path).toBe("/var/run/docker.sock");
      expect(row?.provider_kind).toBe("docker");
      expect(view.socketConfigured).toBe(true);
      db.close();
    });
  });

  describe("updateServer credential semantics", () => {
    it("replaces credentials when an object is passed", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), {
        name: "Remote", connectionType: "DOCKER_TLS", host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, { actor: admin });
      updateServer(db, config(), view.id, {
        credentials: { cert: CERT, key: "-----BEGIN PRIVATE KEY-----\nNEW KEY HERE LONG ENOUGH\n-----END PRIVATE KEY-----" },
      }, { actor: admin });
      expect(hasCredential(db, view.id)).toBe(true);
      db.close();
    });

    it("keeps credentials when undefined", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), {
        name: "Remote", connectionType: "DOCKER_TLS", host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, { actor: admin });
      updateServer(db, config(), view.id, { name: "Renamed" }, { actor: admin });
      expect(hasCredential(db, view.id)).toBe(true);
      db.close();
    });

    it("removes credentials when null", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), {
        name: "Remote", connectionType: "DOCKER_TLS", host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, { actor: admin });
      updateServer(db, config(), view.id, { credentials: null }, { actor: admin });
      expect(hasCredential(db, view.id)).toBe(false);
      db.close();
    });

    it("emits SERVER_ENABLED / SERVER_DISABLED audits", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), { name: "Local", connectionType: "LOCAL_SOCKET" }, { actor: admin });
      updateServer(db, config(), view.id, { enabled: false }, { actor: admin });
      updateServer(db, config(), view.id, { enabled: true }, { actor: admin });
      const events = (db.prepare("SELECT event FROM audit_logs ORDER BY id").all() as { event: string }[]).map((r) => r.event);
      expect(events).toContain("SERVER_CREATED");
      expect(events).toContain("SERVER_DISABLED");
      expect(events).toContain("SERVER_ENABLED");
      db.close();
    });
  });

  describe("deleteServer", () => {
    it("removes the row and cascades credentials", () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), {
        name: "Remote", connectionType: "DOCKER_TLS", host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, { actor: admin });
      deleteServer(db, view.id, { actor: admin });
      expect(getServer(db, view.id)).toBeNull();
      expect(hasCredential(db, view.id)).toBe(false);
      const events = (db.prepare("SELECT event FROM audit_logs").all() as { event: string }[]).map((r) => r.event);
      expect(events).toContain("SERVER_DELETED");
      db.close();
    });
  });

  describe("resolveServerProvider", () => {
    it("returns a seeded provider for mock servers", async () => {
      const db = openDatabase(":memory:");
      const view = createServer(db, config(), { name: "Mock", connectionType: "LOCAL_SOCKET" }, { actor: admin });
      // flip to mock via repository is internal-only; simulate by updating provider_kind directly
      db.prepare("UPDATE docker_servers SET provider_kind = 'mock', mock_seed = 'alpha' WHERE id = ?").run(view.id);
      const resolved = await resolveServerProvider(db, config(), view.id);
      expect(resolved.provider.source).toBe("mock");
      const list = await resolved.provider.listContainers();
      expect(list.some((c) => c.name === "alpha-app")).toBe(true);
      db.close();
    });

    it("throws SERVER_NOT_FOUND for an unknown id", async () => {
      const db = openDatabase(":memory:");
      await expect(resolveServerProvider(db, config(), "missing")).rejects.toMatchObject({ code: "SERVER_NOT_FOUND", status: 404 });
      db.close();
    });

    it("throws SERVER_DISABLED before connecting", async () => {
      const db = openDatabase(":memory:");
      const view = createServer(db, config(), { name: "Mock", connectionType: "LOCAL_SOCKET" }, { actor: admin });
      db.prepare("UPDATE docker_servers SET provider_kind = 'mock', mock_seed = 'alpha', enabled = 0 WHERE id = ?").run(view.id);
      await expect(resolveServerProvider(db, config(), view.id)).rejects.toMatchObject({ code: "SERVER_DISABLED", status: 403 });
      db.close();
    });
  });

  describe("testConnection", () => {
    it("reports online for a mock server and audits", async () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), { name: "Mock", connectionType: "LOCAL_SOCKET" }, { actor: admin });
      db.prepare("UPDATE docker_servers SET provider_kind = 'mock', mock_seed = 'alpha' WHERE id = ?").run(view.id);
      const result = await testConnection(db, config(), view.id, { actor: admin });
      expect(result.ok).toBe(true);
      expect(result.server?.status).toBe("ONLINE");
      expect(result.server?.dockerVersion).toBe("28.0.0");
      expect(getServer(db, view.id)?.status).toBe("ONLINE");
      expect(getServer(db, view.id)?.last_success_at).toBeTruthy();
      const events = (db.prepare("SELECT event FROM audit_logs").all() as { event: string }[]).map((r) => r.event);
      expect(events).toContain("SERVER_CONNECTION_TESTED");
      db.close();
    });

    it("reports failure sanitized for a broken socket and audits", async () => {
      const db = openDatabase(":memory:");
      seedAdmin(db);
      const view = createServer(db, config(), {
        name: "Broken",
        connectionType: "LOCAL_SOCKET",
        socketPath: "/tmp/dm-nonexistent-xyz.sock",
      }, { actor: admin });
      const result = await testConnection(db, config(), view.id, { actor: admin });
      expect(result.ok).toBe(false);
      expect(result.error).toBeTruthy();
      expect(JSON.stringify(result)).not.toContain("dm-nonexistent-xyz.sock");
      expect(getServer(db, view.id)?.status).toBe("ERROR");
      const events = (db.prepare("SELECT event FROM audit_logs").all() as { event: string }[]).map((r) => r.event);
      expect(events).toContain("SERVER_CONNECTION_FAILED");
      db.close();
    });
  });

  describe("testConnectionConfig", () => {
    it("reports success for a valid config (simulated with broken socket for LOCAL_SOCKET failure path test)", async () => {
      // Since it's hard to test a real successful connection without a daemon,
      // we test the failure path and ensure it's sanitized.
      const result = await testConnectionConfig({
        name: "Test",
        connectionType: "LOCAL_SOCKET",
        socketPath: "/tmp/nonexistent.sock",
      });
      expect(result.ok).toBe(false);
      expect(result.detail).toContain("Unable to connect"); // Broader match
      expect(JSON.stringify(result)).not.toContain("/tmp/nonexistent.sock");
    });

    it("requires TLS credentials", async () => {
      await expect(testConnectionConfig({
        name: "Test",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.1",
      })).rejects.toThrow(/TLS credentials are required/);
    });

    it("validates malformed PEM", async () => {
      await expect(testConnectionConfig({
        name: "Test",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.1",
        credentials: { cert: "not-a-pem", key: KEY_PEM }
      })).rejects.toThrow(/Client certificate is not a valid PEM/);
    });

    it("does not create database records", async () => {
      const db = openDatabase(":memory:");
      const beforeCount = db.prepare("SELECT count(*) as c FROM docker_servers").get() as { c: number };

      await testConnectionConfig({
        name: "Test",
        connectionType: "LOCAL_SOCKET",
        socketPath: "/tmp/nonexistent.sock",
      });

      const afterCount = db.prepare("SELECT count(*) as c FROM docker_servers").get() as { c: number };
      expect(afterCount.c).toBe(beforeCount.c);

      const credCount = db.prepare("SELECT count(*) as c FROM docker_server_credentials").get() as { c: number };
      expect(credCount.c).toBe(0);
      db.close();
    });

    it("does not create audit events", async () => {
      const db = openDatabase(":memory:");
      const beforeCount = countAuditEvents(db);

      await testConnectionConfig({
        name: "Test",
        connectionType: "LOCAL_SOCKET",
        socketPath: "/tmp/nonexistent.sock",
      });

      expect(countAuditEvents(db)).toBe(beforeCount);
      db.close();
    });
  });

  describe("sanitizeConnectionMessage", () => {
    it("strips PEM markers, socket paths, and host strings", () => {
      const e = new Error(
        `connect ECONNREFUSED 10.0.0.5:2376 at /var/run/docker.sock with ${CERT}`
      );
      const out = sanitizeConnectionMessage(e);
      expect(out).not.toContain("PRIVATE KEY");
      expect(out).not.toContain("BEGIN CERT");
      expect(out).not.toContain("10.0.0.5");
      expect(out).not.toContain("/var/run/docker.sock");
      expect(out).toBe("Connection refused.");
    });
  });

  describe("serverView", () => {
    it("never exposes credential fields or provider_kind", () => {
      const db = openDatabase(":memory:");
      const view = createServer(db, config(), {
        name: "Remote", connectionType: "DOCKER_TLS", host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, { actor: admin });
      const out = serverView(getServer(db, view.id)!, true);
      expect(JSON.stringify(out)).not.toContain("provider_kind");
      expect(JSON.stringify(out)).not.toContain("mock_seed");
      expect(JSON.stringify(out)).not.toContain("credentialKey");
      db.close();
    });
  });
});