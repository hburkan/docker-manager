import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { openDatabase } from "@/lib/db";
import type { Database } from "better-sqlite3";
import { getAuthConfig } from "@/lib/auth/config";
import { createUser, findUserByEmail } from "@/lib/auth/users";
import { createSession } from "@/lib/auth/sessions";
import { hashPassword } from "@/lib/auth/password";

vi.hoisted(() => {
  process.env.DOCKER_MANAGER_ADMIN_EMAIL = "admin@example.com";
  process.env.DOCKER_MANAGER_ADMIN_PASSWORD = "correct horse battery staple";
  process.env.DOCKER_MANAGER_CREDENTIAL_KEY = "test-credential-key";
});

const { state } = vi.hoisted(() => ({
  state: {
    cookie: null as string | null,
    db: null as unknown as Database,
  },
}));

vi.mock("@/lib/db", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/db")>();
  return { ...actual, getAppDb: () => state.db };
});

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      state.cookie ? { name, value: state.cookie } : undefined,
  }),
}));

import { GET as listContainersGet } from "./containers/route";
import { GET as containerGet } from "./containers/[containerId]/route";
import { GET as logsGet } from "./containers/[containerId]/logs/route";
import { GET as statsGet } from "./containers/[containerId]/stats/route";
import { GET as systemGet } from "./system/route";

const config = getAuthConfig();
const EMAIL = "admin@example.com";
const PASSWORD = "correct horse battery staple";
const MISSING_CONTAINER = "ffffffffffffffffffffffffffffffffffffffff";

function freshDb(): Database {
  const db = openDatabase(":memory:");
  state.db = db;
  return db;
}

function seedMockServer(id: string, name: string, seed: string, enabled = 1, status = "UNKNOWN"): void {
  state.db
    .prepare(
      `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, mock_seed, created_at, updated_at)
       VALUES (?, ?, 'LOCAL_SOCKET', 'mock', ?, ?, ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    )
    .run(id, name, enabled, status, seed);
}

function seedDockerServer(id: string, name: string, socketPath: string, enabled = 1): void {
  state.db
    .prepare(
      `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, socket_path, created_at, updated_at)
       VALUES (?, ?, 'LOCAL_SOCKET', 'docker', ?, 'UNKNOWN', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    )
    .run(id, name, enabled, socketPath);
}

function setStatus(id: string, status: string): void {
  state.db.prepare("UPDATE docker_servers SET status = ? WHERE id = ?").run(status, id);
}

function serverRow(id: string): { status: string; last_error: string | null; last_success_at: string | null } {
  return state.db
    .prepare("SELECT status, last_error, last_success_at FROM docker_servers WHERE id = ?")
    .get(id) as { status: string; last_error: string | null; last_success_at: string | null };
}

async function seedUser(email: string, role: "admin" | "viewer") {
  const existing = findUserByEmail(state.db, email);
  if (existing) return existing;
  return createUser(state.db, {
    email,
    passwordHash: await hashPassword(PASSWORD),
    role,
  });
}

async function seedSession(email: string, role: "admin" | "viewer" = "admin") {
  const user = await seedUser(email, role);
  const { token } = createSession(state.db, user.id, { ttlMs: config.sessionTtlMs });
  state.cookie = token;
  return user;
}

beforeEach(() => {
  freshDb();
  state.cookie = null;
  seedMockServer("srv_alpha", "Alpha", "alpha");
  seedMockServer("srv_beta", "Beta", "beta");
});

describe("server status tracking (F-02)", () => {
  it("ONLINE server + missing container detail -> 404 and stays ONLINE", async () => {
    await seedSession(EMAIL, "admin");
    setStatus("srv_alpha", "ONLINE");
    const res = await containerGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha", containerId: MISSING_CONTAINER }),
    });
    expect(res.status).toBe(404);
    expect(serverRow("srv_alpha").status).toBe("ONLINE");
  });

  it("ONLINE server + missing container logs -> 404 and stays ONLINE", async () => {
    await seedSession(EMAIL, "admin");
    setStatus("srv_alpha", "ONLINE");
    const res = await logsGet(
      new NextRequest(`http://localhost/api/servers/srv_alpha/containers/${MISSING_CONTAINER}/logs?lines=10`),
      { params: Promise.resolve({ serverId: "srv_alpha", containerId: MISSING_CONTAINER }) }
    );
    expect(res.status).toBe(404);
    const row = serverRow("srv_alpha");
    expect(row.status).toBe("ONLINE");
  });

  it("ONLINE server + missing container stats -> 404 and stays ONLINE", async () => {
    await seedSession(EMAIL, "admin");
    setStatus("srv_alpha", "ONLINE");
    const res = await statsGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha", containerId: MISSING_CONTAINER }),
    });
    expect(res.status).toBe(404);
    const row = serverRow("srv_alpha");
    expect(row.status).toBe("ONLINE");
  });

  it("a missing resource on another server does not flip either server to ERROR", async () => {
    await seedSession(EMAIL, "admin");
    setStatus("srv_alpha", "ONLINE");
    setStatus("srv_beta", "ONLINE");
    const res = await logsGet(
      new NextRequest(`http://localhost/api/servers/srv_alpha/containers/${MISSING_CONTAINER}/logs?lines=10`),
      { params: Promise.resolve({ serverId: "srv_alpha", containerId: MISSING_CONTAINER }) }
    );
    expect(res.status).toBe(404);
    expect(serverRow("srv_alpha").status).toBe("ONLINE");
    expect(serverRow("srv_beta").status).toBe("ONLINE");
  });

  it("real provider failure -> server becomes ERROR", async () => {
    seedDockerServer("srv_dead", "Dead", "/nonexistent/dead-docker.sock");
    await seedSession(EMAIL, "admin");
    const res = await systemGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_dead" }),
    });
    expect(res.status).toBe(503);
    expect(serverRow("srv_dead").status).toBe("ERROR");
  });

  it("successful request records ONLINE and clears lastError", async () => {
    await seedSession(EMAIL, "admin");
    state.db
      .prepare("UPDATE docker_servers SET status = 'ERROR', last_error = 'previous failure' WHERE id = ?")
      .run("srv_alpha");
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(res.status).toBe(200);
    const row = serverRow("srv_alpha");
    expect(row.status).toBe("ONLINE");
    expect(row.last_error).toBeNull();
    expect(row.last_success_at).not.toBeNull();
  });

  it("disabled server still returns 403 before any provider connection", async () => {
    seedMockServer("srv_off", "Off", "alpha", 0, "DISABLED");
    await seedSession(EMAIL, "admin");
    const res = await systemGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_off" }),
    });
    expect(res.status).toBe(403);
    expect(serverRow("srv_off").status).toBe("DISABLED");
  });

  it("invalid container id returns 400/404 without touching server status", async () => {
    await seedSession(EMAIL, "admin");
    setStatus("srv_alpha", "ONLINE");
    const res = await statsGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha", containerId: "not-hex!" }),
    });
    expect(res.status).toBe(404);
    expect(serverRow("srv_alpha").status).toBe("ONLINE");
  });
});
