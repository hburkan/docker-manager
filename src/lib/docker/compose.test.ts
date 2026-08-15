import { describe, expect, it } from "vitest";
import { buildComposeProject, groupComposeProjects, listStandaloneContainers } from "./compose";
import type { ComposeInfo, ComposeProjectStatus, Container } from "./types";

type ContainerOverrides = Partial<Omit<Container, "compose">> & {
  compose?: Partial<ComposeInfo>;
};

function makeContainer(partial: ContainerOverrides): Container {
  return {
    id: partial.id ?? "abc",
    shortId: partial.shortId ?? "abc",
    name: partial.name ?? "c",
    image: partial.image ?? "img",
    imageId: partial.imageId ?? "imgid",
    repository: partial.repository ?? null,
    imageTag: partial.imageTag ?? null,
    command: null,
    created: "2026-01-01T00:00:00Z",
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    state: partial.state ?? "running",
    status: partial.status ?? "Up",
    running: partial.running ?? true,
    health: partial.health ?? "none",
    ports: [],
    mounts: [],
    labels: {},
    env: {},
    networks: [],
    compose: {
      project: partial.compose?.project !== undefined ? partial.compose.project : "proj",
      service: partial.compose?.service ?? null,
      workingDir: partial.compose?.workingDir ?? null,
      configFiles: partial.compose?.configFiles ?? [],
      composeFile: null,
      version: null,
    },
    source: partial.source ?? "compose",
    version: partial.version ?? null,
    restarts: 0,
    cpuUsage: null,
    memoryUsageBytes: null,
    memoryLimitBytes: null,
    memoryPercent: null,
  };
}

describe("buildComposeProject", () => {
  it("computes running status when all containers run", () => {
    const members = [
      makeContainer({ name: "web_web-1", compose: { project: "web", service: "web" } }),
      makeContainer({ name: "web_db-1", compose: { project: "web", service: "db" } }),
    ];
    const project = buildComposeProject("web", members);
    expect(project.status).toBe("running");
    expect(project.containerCount).toBe(2);
    expect(project.runningCount).toBe(2);
    expect(project.services).toHaveLength(2);
  });

  it("computes stopped status when none run", () => {
    const members = [
      makeContainer({ name: "web_web-1", running: false, state: "exited", compose: { project: "web", service: "web" } }),
    ];
    const project = buildComposeProject("web", members);
    expect(project.status).toBe("stopped");
  });

  it("computes partial when some run", () => {
    const members = [
      makeContainer({ name: "web_web-1", compose: { project: "web", service: "web" } }),
      makeContainer({ name: "web_db-1", running: false, state: "exited", compose: { project: "web", service: "db" } }),
    ];
    const project = buildComposeProject("web", members);
    expect(project.status).toBe("partial");
  });

  it("computes degraded when a member is unhealthy", () => {
    const members = [
      makeContainer({ name: "web_web-1", health: "unhealthy", compose: { project: "web", service: "web" } }),
      makeContainer({ name: "web_db-1", compose: { project: "web", service: "db" } }),
    ];
    const project = buildComposeProject("web", members);
    expect(project.status).toBe("degraded");
  });
});

describe("groupComposeProjects", () => {
  it("groups containers by project and sorts by name", () => {
    const containers = [
      makeContainer({ name: "b_b-1", compose: { project: "b", service: "b" } }),
      makeContainer({ name: "a_a-1", compose: { project: "a", service: "a" } }),
      makeContainer({ name: "standalone", compose: { project: null, service: null } }),
    ];
    const projects = groupComposeProjects(containers);
    expect(projects.map((p) => p.name)).toEqual(["a", "b"]);
  });

  it("ignores containers without a project", () => {
    const containers = [makeContainer({ name: "x", compose: { project: null, service: null } })];
    expect(groupComposeProjects(containers)).toEqual([]);
  });
});

describe("listStandaloneContainers", () => {
  it("returns only non-compose containers sorted by name", () => {
    const containers = [
      makeContainer({ name: "z", compose: { project: null, service: null } }),
      makeContainer({ name: "a", compose: { project: "proj", service: "a" } }),
      makeContainer({ name: "b", compose: { project: null, service: null } }),
    ];
    const standalone = listStandaloneContainers(containers);
    expect(standalone.map((c) => c.name)).toEqual(["b", "z"]);
  });
});

describe("ComposeProjectStatus type", () => {
  it("is one of the known statuses", () => {
    const statuses: ComposeProjectStatus[] = ["running", "partial", "stopped", "degraded"];
    expect(statuses).toHaveLength(4);
  });
});