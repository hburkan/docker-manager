import { afterEach, describe, expect, it } from "vitest";
import { resolveProviderSource } from "./index";
import { DockerEngineProvider } from "./docker-provider";

const original = process.env.DOCKER_PROVIDER;

afterEach(() => {
  if (original === undefined) {
    delete process.env.DOCKER_PROVIDER;
  } else {
    process.env.DOCKER_PROVIDER = original;
  }
});

describe("resolveProviderSource", () => {
  it("defaults to mock when unset", () => {
    delete process.env.DOCKER_PROVIDER;
    expect(resolveProviderSource()).toBe("mock");
  });

  it("selects the real docker provider when configured", () => {
    process.env.DOCKER_PROVIDER = "docker";
    expect(resolveProviderSource()).toBe("docker");
  });

  it("is case-insensitive", () => {
    process.env.DOCKER_PROVIDER = "DOCKER";
    expect(resolveProviderSource()).toBe("docker");
  });

  it("falls back to mock for unknown or empty values", () => {
    process.env.DOCKER_PROVIDER = "bogus";
    expect(resolveProviderSource()).toBe("mock");
    process.env.DOCKER_PROVIDER = "";
    expect(resolveProviderSource()).toBe("mock");
  });
});

describe("DockerEngineProvider options constructor", () => {
  it("honors a socketPath option", async () => {
    const provider = new DockerEngineProvider({ socketPath: "/tmp/nonexistent.sock" });
    await expect(provider.getSystemInfo()).rejects.toMatchObject({
      code: "DOCKER_UNAVAILABLE",
    });
  });

  it("honors host/port/protocol options", async () => {
    const provider = new DockerEngineProvider({
      host: "127.0.0.1",
      port: 59999,
      protocol: "http",
    });
    await expect(provider.getSystemInfo()).rejects.toMatchObject({
      code: "DOCKER_UNAVAILABLE",
    });
  });
});