import { describe, expect, it } from "vitest";
import { dockerTlsConfig, isValidPem } from "./docker-tls";
import { localSocketConfig } from "./local-socket";
import type { DockerServerRow, DecryptedTlsCredentials } from "@/lib/servers/types";

const CA = "-----BEGIN CERTIFICATE-----\nMIIB fake ca contents here\n-----END CERTIFICATE-----";
const CERT = "-----BEGIN CERTIFICATE-----\nMIIB fake cert contents here\n-----END CERTIFICATE-----";
const KEY = "-----BEGIN PRIVATE KEY-----\nMIIE fake private key contents here\n-----END PRIVATE KEY-----";

function server(overrides: Partial<DockerServerRow> = {}): DockerServerRow {
  return {
    id: "s1",
    name: "Remote",
    description: null,
    connection_type: "DOCKER_TLS",
    provider_kind: "docker",
    socket_path: null,
    host: "10.0.0.5",
    port: null,
    tls_verify: 1,
    enabled: 1,
    status: "UNKNOWN",
    mock_seed: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    last_checked_at: null,
    last_success_at: null,
    last_error: null,
    ...overrides,
  };
}

describe("isValidPem", () => {
  it("accepts well-formed PEM blocks", () => {
    expect(isValidPem(CERT)).toBe(true);
    expect(isValidPem(KEY)).toBe(true);
  });

  it("rejects malformed input", () => {
    expect(isValidPem("")).toBe(false);
    expect(isValidPem("-----BEGIN CERTIFICATE-----")).toBe(false);
    expect(isValidPem("not a pem")).toBe(false);
  });
});

describe("dockerTlsConfig", () => {
  it("builds a TLS config with defaults", () => {
    const creds: DecryptedTlsCredentials = { ca: CA, cert: CERT, key: KEY };
    const cfg = dockerTlsConfig(server(), creds);
    expect(cfg.kind).toBe("docker-tls");
    if (cfg.kind === "docker-tls") {
      expect(cfg.host).toBe("10.0.0.5");
      expect(cfg.port).toBe(2376);
      expect(cfg.verifyTls).toBe(true);
      expect(cfg.cert).toBe(CERT);
      expect(cfg.key).toBe(KEY);
    }
  });

  it("honors explicit port and tls_verify=0", () => {
    const cfg = dockerTlsConfig(server({ port: 12345, tls_verify: 0 }), { cert: CERT, key: KEY });
    if (cfg.kind === "docker-tls") {
      expect(cfg.port).toBe(12345);
      expect(cfg.verifyTls).toBe(false);
    }
  });

  it("throws when host is missing", () => {
    expect(() => dockerTlsConfig(server({ host: null }), { cert: CERT, key: KEY })).toThrow(
      /Host is required/
    );
  });

  it("throws on invalid PEM", () => {
    expect(() => dockerTlsConfig(server(), { cert: "bad", key: KEY })).toThrow(/valid PEM/);
    expect(() => dockerTlsConfig(server(), { cert: CERT, key: "bad" })).toThrow(/valid PEM/);
    expect(() => dockerTlsConfig(server(), { ca: "bad", cert: CERT, key: KEY })).toThrow(/valid PEM/);
  });
});

describe("localSocketConfig", () => {
  it("uses the configured socket path", () => {
    const cfg = localSocketConfig(server({ connection_type: "LOCAL_SOCKET", socket_path: "/tmp/docker.sock" }));
    expect(cfg).toEqual({ kind: "local-socket", socketPath: "/tmp/docker.sock" });
  });

  it("defaults the socket path", () => {
    const cfg = localSocketConfig(server({ connection_type: "LOCAL_SOCKET", socket_path: null }));
    expect(cfg).toEqual({ kind: "local-socket", socketPath: "/var/run/docker.sock" });
  });
});