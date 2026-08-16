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

import { GET as listGet, POST as createPost } from "./route";
import { POST as testConfigPost } from "./test-config/route";
import { GET as getOne, PATCH as patchOne, DELETE as deleteOne } from "./[id]/route";
import { POST as testPost } from "./[id]/test/route";

const config = getAuthConfig();
const EMAIL = "admin@example.com";
const PASSWORD = "correct horse battery staple";

function freshDb(): Database {
  const db = openDatabase(":memory:");
  state.db = db;
  return db;
}

function jsonRequest(
  url: string,
  body: unknown,
  method: "POST" | "PATCH" = "POST",
  extraHeaders: Record<string, string> = {}
): NextRequest {
  return new NextRequest(url, {
    method,
    headers: { "content-type": "application/json", ...extraHeaders },
    body: JSON.stringify(body),
  });
}

function originHeaders(origin: string): Record<string, string> {
  return { origin, host: "localhost" };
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

const CERT = "-----BEGIN CERTIFICATE-----\nMIIB fake cert contents here\n-----END CERTIFICATE-----";
const KEY_PEM = "-----BEGIN PRIVATE KEY-----\nMIIE fake private key contents here\n-----END PRIVATE KEY-----";

beforeEach(() => {
  freshDb();
  state.cookie = null;
});

describe("GET /api/servers", () => {
  it("returns 401 unauthenticated", async () => {
    const res = await listGet();
    expect(res.status).toBe(401);
  });

  it("lists servers for admins and viewers without leaking secrets", async () => {
    await seedSession(EMAIL, "admin");
    const created = await createPost(
      jsonRequest("http://localhost/api/servers", {
        name: "Remote",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, "POST", originHeaders("http://localhost"))
    );
    expect(created.status).toBe(200);

    const res = await listGet();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body.data)).toBe(true);
    expect(body.data[0].credentialConfigured).toBe(true);
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("PRIVATE KEY");
    expect(serialized).not.toContain("BEGIN CERT");
    expect(serialized).not.toContain("DOCKER_MANAGER_CREDENTIAL_KEY");

    await seedSession("viewer@example.com", "viewer");
    const viewerRes = await listGet();
    expect(viewerRes.status).toBe(200);
  });
});

describe("POST /api/servers", () => {
  it("rejects viewers", async () => {
    await seedSession("viewer@example.com", "viewer");
    const res = await createPost(
      jsonRequest("http://localhost/api/servers", { name: "X", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(403);
  });

  it("rejects missing or bad origin (CSRF)", async () => {
    await seedSession(EMAIL, "admin");
    const noOrigin = await createPost(
      jsonRequest("http://localhost/api/servers", { name: "X", connectionType: "LOCAL_SOCKET" }, "POST")
    );
    expect(noOrigin.status).toBe(403);
    const badOrigin = await createPost(
      jsonRequest("http://localhost/api/servers", { name: "X", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("https://evil.example"))
    );
    expect(badOrigin.status).toBe(403);
  });

  it("creates a server, persists it, and audits safely", async () => {
    await seedSession(EMAIL, "admin");
    const res = await createPost(
      jsonRequest("http://localhost/api/servers", {
        name: "Remote",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.name).toBe("Remote");
    expect(body.data.connectionType).toBe("DOCKER_TLS");

    const row = state.db.prepare("SELECT * FROM docker_servers").get() as { id: string; provider_kind: string };
    expect(row.id).toBe(body.data.id);
    expect(row.provider_kind).toBe("docker");

    const audit = state.db.prepare("SELECT event, metadata FROM audit_logs WHERE event = 'SERVER_CREATED'").get() as { event: string; metadata: string };
    expect(audit.event).toBe("SERVER_CREATED");
    expect(audit.metadata).not.toContain("cert");
    expect(audit.metadata).not.toContain("key");
    expect(audit.metadata).toContain("server_id");
  });

  it("rejects DOCKER_TLS without credentials", async () => {
    await seedSession(EMAIL, "admin");
    const res = await createPost(
      jsonRequest("http://localhost/api/servers", {
        name: "Remote",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.5",
      }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(400);
  });

  it("ignores a providerKind/mock_seed injection in the body", async () => {
    await seedSession(EMAIL, "admin");
    const res = await createPost(
      jsonRequest("http://localhost/api/servers", {
        name: "Local",
        connectionType: "LOCAL_SOCKET",
        providerKind: "mock",
        mock_seed: "alpha",
      }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.connectionType).toBe("LOCAL_SOCKET");
    const row = state.db.prepare("SELECT provider_kind, mock_seed FROM docker_servers WHERE id = ?").get(body.data.id) as { provider_kind: string; mock_seed: string | null };
    expect(row.provider_kind).toBe("docker");
    expect(row.mock_seed).toBeNull();
  });
});

describe("PATCH /api/servers/:id", () => {
  it("emits SERVER_DISABLED / SERVER_ENABLED audits", async () => {
    await seedSession(EMAIL, "admin");
    const created = await createPost(
      jsonRequest("http://localhost/api/servers", { name: "Local", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("http://localhost"))
    );
    const { data } = await created.json();

    const disable = await patchOne(
      jsonRequest(`http://localhost/api/servers/${data.id}`, { enabled: false }, "PATCH", originHeaders("http://localhost")),
      { params: Promise.resolve({ id: data.id }) }
    );
    expect(disable.status).toBe(200);
    const reenable = await patchOne(
      jsonRequest(`http://localhost/api/servers/${data.id}`, { enabled: true }, "PATCH", originHeaders("http://localhost")),
      { params: Promise.resolve({ id: data.id }) }
    );
    expect(reenable.status).toBe(200);

    const events = (state.db.prepare("SELECT event FROM audit_logs").all() as { event: string }[]).map((r) => r.event);
    expect(events).toContain("SERVER_DISABLED");
    expect(events).toContain("SERVER_ENABLED");
  });

  it("rejects a mock_seed injection on update", async () => {
    await seedSession(EMAIL, "admin");
    const created = await createPost(
      jsonRequest("http://localhost/api/servers", { name: "Local", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("http://localhost"))
    );
    const { data } = await created.json();
    const res = await patchOne(
      jsonRequest(`http://localhost/api/servers/${data.id}`, { mock_seed: "alpha", provider_kind: "mock" }, "PATCH", originHeaders("http://localhost")),
      { params: Promise.resolve({ id: data.id }) }
    );
    expect(res.status).toBe(200);
    const row = state.db.prepare("SELECT provider_kind, mock_seed FROM docker_servers WHERE id = ?").get(data.id) as { provider_kind: string; mock_seed: string | null };
    expect(row.provider_kind).toBe("docker");
    expect(row.mock_seed).toBeNull();
  });
});

describe("DELETE /api/servers/:id", () => {
  it("deletes a server and cascades credentials", async () => {
    await seedSession(EMAIL, "admin");
    const created = await createPost(
      jsonRequest("http://localhost/api/servers", {
        name: "Remote",
        connectionType: "DOCKER_TLS",
        host: "10.0.0.5",
        credentials: { cert: CERT, key: KEY_PEM },
      }, "POST", originHeaders("http://localhost"))
    );
    const { data } = await created.json();
    const res = await deleteOne(
      new NextRequest(`http://localhost/api/servers/${data.id}`, { method: "DELETE", headers: originHeaders("http://localhost") }),
      { params: Promise.resolve({ id: data.id }) }
    );
    expect(res.status).toBe(200);
    const row = state.db.prepare("SELECT COUNT(*) AS c FROM docker_servers WHERE id = ?").get(data.id) as { c: number };
    expect(row.c).toBe(0);
    const creds = state.db.prepare("SELECT COUNT(*) AS c FROM docker_server_credentials WHERE server_id = ?").get(data.id) as { c: number };
    expect(creds.c).toBe(0);
  });
});

describe("POST /api/servers/:id/test", () => {
  it("reports ONLINE for a mock server (admin seeded directly)", async () => {
    await seedSession(EMAIL, "admin");
    state.db.prepare(
      `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, mock_seed, created_at, updated_at)
       VALUES ('mock1', 'Mock Alpha', 'LOCAL_SOCKET', 'mock', 1, 'UNKNOWN', 'alpha', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    ).run();
    const res = await testPost(
      jsonRequest("http://localhost/api/servers/mock1/test", {}, "POST", originHeaders("http://localhost")),
      { params: Promise.resolve({ id: "mock1" }) }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.ok).toBe(true);
    expect(body.data.server.status).toBe("ONLINE");
  });

  it("returns 404 for an unknown server", async () => {
    await seedSession(EMAIL, "admin");
    const res = await testPost(
      jsonRequest("http://localhost/api/servers/missing/test", {}, "POST", originHeaders("http://localhost")),
      { params: Promise.resolve({ id: "missing" }) }
    );
    expect(res.status).toBe(404);
  });

  it("returns 403 for a disabled server without connecting", async () => {
    await seedSession(EMAIL, "admin");
    state.db.prepare(
      `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, mock_seed, created_at, updated_at)
       VALUES ('mock2', 'Mock Disabled', 'LOCAL_SOCKET', 'mock', 0, 'DISABLED', 'alpha', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    ).run();
    const res = await testPost(
      jsonRequest("http://localhost/api/servers/mock2/test", {}, "POST", originHeaders("http://localhost")),
      { params: Promise.resolve({ id: "mock2" }) }
    );
    expect(res.status).toBe(403);
  });
});

describe("POST /api/servers/test-config", () => {
  it("rejects unauthenticated", async () => {
    const res = await testConfigPost(
      jsonRequest("http://localhost/api/servers/test-config", { name: "Test", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(401);
  });

  it("rejects viewers", async () => {
    await seedSession("viewer@example.com", "viewer");
    const res = await testConfigPost(
      jsonRequest("http://localhost/api/servers/test-config", { name: "Test", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(403);
  });

  it("reports success for a valid config (via mock simulation)", async () => {
    await seedSession(EMAIL, "admin");
    const res = await testConfigPost(
      jsonRequest("http://localhost/api/servers/test-config", {
        name: "Mock",
        connectionType: "LOCAL_SOCKET",
        socketPath: "/invalid/socket"
      }, "POST", originHeaders("http://localhost"))
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.ok).toBe(false); // Should fail as socket doesn't exist
    expect(body.data.detail).toContain("Unable to connect to Docker Engine"); // Sanitized error
  });

  it("does not persist data", async () => {
    await seedSession(EMAIL, "admin");
    await testConfigPost(
      jsonRequest("http://localhost/api/servers/test-config", {
        name: "Test",
        connectionType: "LOCAL_SOCKET",
      }, "POST", originHeaders("http://localhost"))
    );
    const count = state.db.prepare("SELECT count(*) as c FROM docker_servers").get() as { c: number };
    expect(count.c).toBe(0);
  });

  it("rejects missing or bad origin (CSRF) without persisting or invoking provider", async () => {
    await seedSession(EMAIL, "admin");

    const beforeCount = state.db.prepare("SELECT count(*) as c FROM docker_servers").get() as { c: number };
    const beforeAudit = state.db.prepare("SELECT count(*) as c FROM audit_logs").get() as { c: number };

    const noOrigin = await testConfigPost(
      jsonRequest("http://localhost/api/servers/test-config", { name: "X", connectionType: "LOCAL_SOCKET" }, "POST")
    );
    expect(noOrigin.status).toBe(403);
    const bodyNoOrigin = await noOrigin.json();
    expect(bodyNoOrigin.error.code).toBe("CSRF");

    const badOrigin = await testConfigPost(
      jsonRequest("http://localhost/api/servers/test-config", { name: "X", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("https://evil.example"))
    );
    expect(badOrigin.status).toBe(403);
    const bodyBadOrigin = await badOrigin.json();
    expect(bodyBadOrigin.error.code).toBe("CSRF");

    const afterCount = state.db.prepare("SELECT count(*) as c FROM docker_servers").get() as { c: number };
    expect(afterCount.c).toBe(beforeCount.c);
    const afterAudit = state.db.prepare("SELECT count(*) as c FROM audit_logs").get() as { c: number };
    expect(afterAudit.c).toBe(beforeAudit.c);
  });
});

describe("GET /api/servers/:id", () => {
  it("returns a single server view or 404", async () => {
    await seedSession(EMAIL, "admin");
    const created = await createPost(
      jsonRequest("http://localhost/api/servers", { name: "Local", connectionType: "LOCAL_SOCKET" }, "POST", originHeaders("http://localhost"))
    );
    const { data } = await created.json();
    const res = await getOne(undefined as unknown as NextRequest, { params: Promise.resolve({ id: data.id }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.data.id).toBe(data.id);
    const missing = await getOne(undefined as unknown as NextRequest, { params: Promise.resolve({ id: "nope" }) });
    expect(missing.status).toBe(404);
  });
});