import { describe, expect, it } from "vitest";
import { DockerProviderFactory } from "./provider-factory";
import type { DockerServerRow } from "@/lib/servers/types";

const CA = "-----BEGIN CERTIFICATE-----\nMIIB fake ca contents here\n-----END CERTIFICATE-----";
const CERT = "-----BEGIN CERTIFICATE-----\nMIIB fake cert contents here\n-----END CERTIFICATE-----";
const KEY = "-----BEGIN PRIVATE KEY-----\nMIIE fake private key contents here\n-----END PRIVATE KEY-----";

function server(overrides: Partial<DockerServerRow> = {}): DockerServerRow {
  return {
    id: "s1",
    name: "Test",
    description: null,
    connection_type: "LOCAL_SOCKET",
    provider_kind: "docker",
    socket_path: "/var/run/docker.sock",
    host: null,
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

describe("DockerProviderFactory", () => {
  it("builds a seeded mock provider for mock servers", async () => {
    const provider = DockerProviderFactory.create(
      server({ provider_kind: "mock", mock_seed: "alpha" })
    );
    expect(provider.source).toBe("mock");
    const containers = await provider.listContainers();
    expect(containers.some((c) => c.name === "alpha-app")).toBe(true);
  });

  it("builds a real provider for local socket (not a mock)", async () => {
    const provider = DockerProviderFactory.create(
      server({ connection_type: "LOCAL_SOCKET", socket_path: "/tmp/nonexistent.sock" })
    );
    expect(provider.source).toBe("docker");
    await expect(provider.getSystemInfo()).rejects.toMatchObject({ code: "DOCKER_UNAVAILABLE" });
  });

  it("requires credentials for DOCKER_TLS", () => {
    expect(() =>
      DockerProviderFactory.create(server({ connection_type: "DOCKER_TLS", host: "10.0.0.5" }))
    ).toThrow(/credentials are required/i);
  });

  it("builds a TLS provider with credentials", () => {
    const provider = DockerProviderFactory.create(
      server({ connection_type: "DOCKER_TLS", host: "10.0.0.5" }),
      { ca: CA, cert: CERT, key: KEY }
    );
    expect(provider.source).toBe("docker");
  });

  it("builds a legacy TCP provider", () => {
    const provider = DockerProviderFactory.create(
      server({ connection_type: "LEGACY_TCP", host: "127.0.0.1", port: 2375 })
    );
    expect(provider.source).toBe("docker");
  });

  it("throws for an unknown connection type", () => {
    expect(() =>
      DockerProviderFactory.create(server({ connection_type: "SSH" as never, host: null }))
    ).toThrow();
  });
});