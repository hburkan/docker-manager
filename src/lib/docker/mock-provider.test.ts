import { describe, expect, it } from "vitest";
import { MockDockerProvider } from "./mock-provider";
import { MOCK_RAW_CONTAINERS } from "./mock-data";
import { notFoundError } from "./errors";

const provider = new MockDockerProvider();

describe("MockDockerProvider", () => {
  it("exposes mock as its source", () => {
    expect(provider.source).toBe("mock");
  });

  it("lists containers from mock fixtures", async () => {
    const containers = await provider.listContainers();
    expect(containers.length).toBe(MOCK_RAW_CONTAINERS.length);
  });

  it("finds a container by short id", async () => {
    const containers = await provider.listContainers();
    const target = containers[0];
    const found = await provider.getContainer(target.shortId);
    expect(found?.id).toBe(target.id);
  });

  it("returns null for an unknown container", async () => {
    expect(await provider.getContainer("ffffffffffff")).toBeNull();
  });

  it("returns stats for running containers", async () => {
    const containers = await provider.listContainers();
    const running = containers.find((c) => c.running);
    if (!running) throw new Error("expected a running container in mock data");
    const stats = await provider.getContainerStats(running.id);
    expect(stats).not.toBeNull();
    expect(stats?.memoryUsageBytes).toBeGreaterThan(0);
  });

  it("returns null stats for stopped containers", async () => {
    const containers = await provider.listContainers();
    const stopped = containers.find((c) => !c.running);
    if (!stopped) throw new Error("expected a stopped container in mock data");
    expect(await provider.getContainerStats(stopped.id)).toBeNull();
  });

  it("returns logs for a container", async () => {
    const containers = await provider.listContainers();
    const logs = await provider.getContainerLogs(containers[0].id, { lines: 10 });
    expect(logs.length).toBe(10);
    expect(logs[0]).toHaveProperty("message");
    expect(logs[0]).toHaveProperty("stream");
  });

  it("returns a consistent system info", async () => {
    const info = await provider.getSystemInfo();
    expect(info.hostname).toBe("vps-hbo");
    expect(info.containers).toBe(MOCK_RAW_CONTAINERS.length);
  });

  it("compose projects reflect mock data", async () => {
    const projects = await provider.getComposeProjects();
    expect(projects.length).toBeGreaterThan(0);
    const billionmail = projects.find((p) => p.name === "billionmail");
    expect(billionmail?.services.length).toBe(7);
  });

  it("throws a typed error for invalid container stats access", async () => {
    try {
      await provider.getContainerStats("ffffffffffff");
      throw new Error("expected an error");
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message).toBeTruthy();
    }
  });

  it("getStandaloneContainers returns non-compose containers", async () => {
    const standalone = await provider.getStandaloneContainers();
    expect(standalone.every((c) => !c.compose.project)).toBe(true);
  });
});

describe("MockDockerProvider seed datasets", () => {
  it("seed alpha exposes only alpha containers", async () => {
    const provider = new MockDockerProvider({ seed: "alpha" });
    const containers = await provider.listContainers();
    const names = containers.map((c) => c.name);
    expect(names).toContain("alpha-app");
    expect(names).not.toContain("beta-app");
  });

  it("seed beta exposes only beta containers", async () => {
    const provider = new MockDockerProvider({ seed: "beta" });
    const containers = await provider.listContainers();
    const names = containers.map((c) => c.name);
    expect(names).toContain("beta-app");
    expect(names).not.toContain("alpha-app");
  });

  it("resolves the shared container id per seed", async () => {
    const alpha = new MockDockerProvider({ seed: "alpha" });
    const beta = new MockDockerProvider({ seed: "beta" });
    const shared = "abc123def456abc123def456abc123def456";
    expect((await alpha.getContainer(shared))?.name).toBe("alpha-app");
    expect((await beta.getContainer(shared))?.name).toBe("beta-app");
    expect((await alpha.listContainers()).find((c) => c.id === shared)?.id).toBe(shared);
    expect((await beta.listContainers()).find((c) => c.id === shared)?.id).toBe(shared);
  });

  it("system info hostname reflects the seed", async () => {
    expect((await new MockDockerProvider({ seed: "alpha" }).getSystemInfo()).hostname).toBe("server-a");
    expect((await new MockDockerProvider({ seed: "beta" }).getSystemInfo()).hostname).toBe("server-b");
  });

  it("default constructor keeps the original hostname", async () => {
    const info = await new MockDockerProvider().getSystemInfo();
    expect(info.hostname).toBe("vps-hbo");
  });
});

describe("notFoundError", () => {
  it("produces a CONTAINER_NOT_FOUND error", () => {
    const err = notFoundError("container", "abc");
    expect(err.code).toBe("CONTAINER_NOT_FOUND");
    expect(err.message).toContain("abc");
  });
});