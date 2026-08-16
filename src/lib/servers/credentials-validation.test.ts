import { describe, expect, it } from "vitest";
import { openDatabase } from "@/lib/db";
import type { AuthConfig } from "@/lib/auth/config";
import type { SessionUser } from "@/lib/auth/sessions";
import { createUser } from "@/lib/auth/users";
import { hasCredential, getCredentialBlob } from "./credentials";
import { getServer } from "./repository";
import { createServer, updateServer } from "./service";
import { ServerError } from "./errors";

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

function expectValidationError(fn: () => unknown): ServerError {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(ServerError);
    const err = e as ServerError;
    expect(err.status).toBe(400);
    return err;
  }
  throw new Error("Expected a ServerError to be thrown");
}

const TLS_CREATE = {
  name: "Remote",
  connectionType: "DOCKER_TLS" as const,
  host: "10.0.0.5",
};

describe("TLS credentials input validation (F-03)", () => {
  it("credentials as string -> controlled 400", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(db, config(), { ...TLS_CREATE, credentials: "not-an-object" as never }, { actor: admin })
    );
    expect(err.message).toMatch(/object with cert and key/);
    expect(err.message).not.toContain("not-an-object");
  });

  it("credentials as number -> controlled 400", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(db, config(), { ...TLS_CREATE, credentials: 123 as never }, { actor: admin })
    );
    expect(err.status).toBe(400);
  });

  it("credentials as array -> controlled 400", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(db, config(), { ...TLS_CREATE, credentials: [CERT, KEY_PEM] as never }, { actor: admin })
    );
    expect(err.status).toBe(400);
  });

  it("credentials as null -> controlled 400 (TLS requires credentials)", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(db, config(), { ...TLS_CREATE, credentials: null }, { actor: admin })
    );
    expect(err.message).toMatch(/TLS credentials are required/);
  });

  it("missing credentials -> existing intended behavior preserved", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(db, config(), { ...TLS_CREATE, credentials: undefined }, { actor: admin })
    );
    expect(err.message).toMatch(/TLS credentials are required/);
  });

  it("malformed cert -> controlled 400", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(
        db,
        config(),
        { ...TLS_CREATE, credentials: { cert: "not a pem", key: KEY_PEM } },
        { actor: admin }
      )
    );
    expect(err.message).toMatch(/Client certificate/);
  });

  it("malformed key -> controlled 400", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(
        db,
        config(),
        { ...TLS_CREATE, credentials: { cert: CERT, key: 42 as never } },
        { actor: admin }
      )
    );
    expect(err.message).toMatch(/Client private key/);
  });

  it("malformed ca -> controlled 400", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const err = expectValidationError(() =>
      createServer(
        db,
        config(),
        { ...TLS_CREATE, credentials: { ca: ["array", "ca"] as never, cert: CERT, key: KEY_PEM } },
        { actor: admin }
      )
    );
    expect(err.message).toMatch(/CA certificate/);
  });

  it("valid credentials -> existing behavior unchanged (encrypted at rest)", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const view = createServer(
      db,
      config(),
      {
        ...TLS_CREATE,
        credentials: { ca: CA, cert: CERT, key: KEY_PEM },
      },
      { actor: admin }
    );
    expect(view.credentialConfigured).toBe(true);
    expect(hasCredential(db, view.id)).toBe(true);
    const blob = getCredentialBlob(db, view.id)!;
    expect(blob.encrypted_payload).toContain("\"v\":1");
    expect(blob.encrypted_payload).not.toContain(KEY_PEM);
    const row = getServer(db, view.id)!;
    expect(row.provider_kind).toBe("docker");
  });

  it("update with non-object credentials -> controlled 400 and existing credentials untouched", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const view = createServer(
      db,
      config(),
      { ...TLS_CREATE, credentials: { cert: CERT, key: KEY_PEM } },
      { actor: admin }
    );
    const before = getCredentialBlob(db, view.id)!.encrypted_payload;
    const err = expectValidationError(() =>
      updateServer(db, config(), view.id, { credentials: "oops" as never }, { actor: admin })
    );
    expect(err.message).toMatch(/object with cert and key/);
    expect(getCredentialBlob(db, view.id)!.encrypted_payload).toBe(before);
  });

  it("update with valid replacement credentials still works", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const view = createServer(
      db,
      config(),
      { ...TLS_CREATE, credentials: { cert: CERT, key: KEY_PEM } },
      { actor: admin }
    );
    const updated = updateServer(
      db,
      config(),
      view.id,
      { credentials: { cert: CERT, key: KEY_PEM, ca: CA } },
      { actor: admin }
    );
    expect(updated.credentialConfigured).toBe(true);
    expect(hasCredential(db, view.id)).toBe(true);
  });

  it("update with credentials null deletes stored credentials (existing behavior)", () => {
    const db = openDatabase(":memory:");
    seedAdmin(db);
    const view = createServer(
      db,
      config(),
      { ...TLS_CREATE, credentials: { cert: CERT, key: KEY_PEM } },
      { actor: admin }
    );
    expect(hasCredential(db, view.id)).toBe(true);
    updateServer(db, config(), view.id, { credentials: null }, { actor: admin });
    expect(hasCredential(db, view.id)).toBe(false);
  });
});
