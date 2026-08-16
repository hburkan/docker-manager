import { beforeEach, describe, expect, it, vi } from "vitest";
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

import { GET as listContainersGet, POST as listContainersPost } from "./containers/route";
import { GET as containerGet } from "./containers/[containerId]/route";
import { GET as systemGet } from "./system/route";
import { GET as imagesGet } from "./images/route";
import { GET as volumesGet } from "./volumes/route";
import { GET as networksGet } from "./networks/route";
import { GET as composeGet } from "./compose/route";

const config = getAuthConfig();
const EMAIL = "admin@example.com";
const PASSWORD = "correct horse battery staple";

const CONTAINER_ID = "abc123def456abc123def456abc123def456";

function freshDb(): Database {
  const db = openDatabase(":memory:");
  state.db = db;
  return db;
}

function seedMockServer(id: string, name: string, seed: string, enabled = 1): void {
  state.db
    .prepare(
      `INSERT INTO docker_servers (id, name, connection_type, provider_kind, enabled, status, mock_seed, created_at, updated_at)
       VALUES (?, ?, 'LOCAL_SOCKET', 'mock', ?, 'UNKNOWN', ?, '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')`
    )
    .run(id, name, enabled, seed);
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

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T;
}

describe("server-scoped data routes — multi-server isolation", () => {
  it("returns 401 unauthenticated", async () => {
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(res.status).toBe(401);
  });

  it("lists alpha containers without beta leakage", async () => {
    await seedSession(EMAIL, "admin");
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(res.status).toBe(200);
    const body = await readJson<{ data: { name: string }[]; meta: { source: string } }>(res);
    const names = body.data.map((c) => c.name);
    expect(names).toContain("alpha-app");
    expect(names).not.toContain("beta-app");
    expect(names).not.toContain("beta-worker");
    expect(body.meta.source).toBe("mock");
  });

  it("lists beta containers without alpha leakage", async () => {
    await seedSession(EMAIL, "admin");
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_beta" }),
    });
    expect(res.status).toBe(200);
    const body = await readJson<{ data: { name: string }[] }>(res);
    const names = body.data.map((c) => c.name);
    expect(names).toContain("beta-app");
    expect(names).toContain("beta-worker");
    expect(names).not.toContain("alpha-app");
    expect(names).not.toContain("alpha-db");
  });

  it("resolves the same container id per server without cross-contamination", async () => {
    await seedSession(EMAIL, "admin");
    const alpha = await containerGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha", containerId: CONTAINER_ID }),
    });
    expect(alpha.status).toBe(200);
    const alphaBody = await readJson<{ data: { name: string } }>(alpha);
    expect(alphaBody.data.name).toBe("alpha-app");

    const beta = await containerGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_beta", containerId: CONTAINER_ID }),
    });
    expect(beta.status).toBe(200);
    const betaBody = await readJson<{ data: { name: string } }>(beta);
    expect(betaBody.data.name).toBe("beta-app");
  });

  it("returns 404 for a container id that only exists on the other server", async () => {
    await seedSession(EMAIL, "admin");
    const res = await containerGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_beta", containerId: "a1111111111111111111111111111111111" }),
    });
    expect(res.status).toBe(404);
  });

  it("reports per-server system info hostnames", async () => {
    await seedSession(EMAIL, "admin");
    const alpha = await systemGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(alpha.status).toBe(200);
    const alphaBody = await readJson<{ data: { hostname: string } }>(alpha);
    expect(alphaBody.data.hostname).toBe("server-a");

    const beta = await systemGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_beta" }),
    });
    const betaBody = await readJson<{ data: { hostname: string } }>(beta);
    expect(betaBody.data.hostname).toBe("server-b");
  });

  it("returns 404 for an unknown serverId", async () => {
    await seedSession(EMAIL, "admin");
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_missing" }),
    });
    expect(res.status).toBe(404);
  });

  it("returns 403 for a disabled server without connecting", async () => {
    seedMockServer("srv_off", "Off", "alpha", 0);
    await seedSession(EMAIL, "admin");
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_off" }),
    });
    expect(res.status).toBe(403);
    const body = await readJson<{ error: { code: string } }>(res);
    expect(body.error.code).toBe("SERVER_DISABLED");
  });

  it("serves images/volumes/networks/compose per server with mock source", async () => {
    await seedSession(EMAIL, "admin");
    const images = await imagesGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(images.status).toBe(200);
    const imagesBody = await readJson<{ meta: { source: string } }>(images);
    expect(imagesBody.meta.source).toBe("mock");

    const volumes = await volumesGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(volumes.status).toBe(200);

    const networks = await networksGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(networks.status).toBe(200);

    const compose = await composeGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(compose.status).toBe(200);
  });

  it("lets viewers read but rejects mutations with 405", async () => {
    await seedSession("viewer@example.com", "viewer");
    const read = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    expect(read.status).toBe(200);

    const mutation = await listContainersPost();
    expect(mutation.status).toBe(405);
  });

  it("response bodies contain no credential/PEM material", async () => {
    await seedSession(EMAIL, "admin");
    const res = await listContainersGet(new Request("http://localhost/"), {
      params: Promise.resolve({ serverId: "srv_alpha" }),
    });
    const text = await res.text();
    expect(text).not.toMatch(/BEGIN (CERTIFICATE|PRIVATE KEY)/);
    expect(text).not.toMatch(/encrypted_payload/);
    expect(text).not.toMatch(/client_secret/);
  });
});
