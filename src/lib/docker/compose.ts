import type {
  ComposeProject,
  ComposeProjectStatus,
  ComposeService,
  Container,
} from "./types";

export function getComposeProjectName(container: Container): string | null {
  return container.compose.project;
}

export function isStandalone(container: Container): boolean {
  return !container.compose.project;
}

export function groupComposeProjects(containers: Container[]): ComposeProject[] {
  const grouped = new Map<string, Container[]>();
  for (const c of containers) {
    const project = c.compose.project;
    if (!project) continue;
    const list = grouped.get(project) ?? [];
    list.push(c);
    grouped.set(project, list);
  }

  const projects: ComposeProject[] = [];
  for (const [name, members] of grouped) {
    projects.push(buildComposeProject(name, members));
  }
  return projects.sort((a, b) => a.name.localeCompare(b.name));
}

export function buildComposeProject(name: string, members: Container[]): ComposeProject {
  const services = new Map<string, ComposeService>();
  for (const c of members) {
    const serviceName = c.compose.service ?? c.name;
    if (!services.has(serviceName)) {
      services.set(serviceName, {
        name: serviceName,
        containerId: c.id,
        containerName: c.name,
        image: c.image,
        version: c.version,
        state: c.state,
        health: c.health,
        running: c.running,
        ports: c.ports,
      });
    }
  }

  const first = members[0];
  const source = members.some((c) => c.source === "aapanel") ? "aapanel" : "compose";
  const configFiles = first?.compose.configFiles ?? [];
  const runningCount = members.filter((c) => c.running).length;
  const unhealthyCount = members.filter((c) => c.health === "unhealthy").length;

  let status: ComposeProjectStatus;
  if (runningCount === 0) {
    status = "stopped";
  } else if (unhealthyCount > 0) {
    status = "degraded";
  } else if (runningCount < members.length) {
    status = "partial";
  } else {
    status = "running";
  }

  return {
    name,
    workingDir: first?.compose.workingDir ?? null,
    configFiles,
    composeFile: first?.compose.composeFile ?? null,
    version: first?.compose.version ?? null,
    source,
    services: [...services.values()].sort((a, b) => a.name.localeCompare(b.name)),
    containerCount: members.length,
    runningCount,
    status,
  };
}

export function listStandaloneContainers(containers: Container[]): Container[] {
  return containers
    .filter(isStandalone)
    .sort((a, b) => a.name.localeCompare(b.name));
}