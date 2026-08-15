import type { AppSource, ComposeInfo } from "./types";

export const COMPOSE_LABELS = {
  project: "com.docker.compose.project",
  service: "com.docker.compose.service",
  workingDir: "com.docker.compose.project.working_dir",
  configFiles: "com.docker.compose.project.config_files",
  version: "com.docker.compose.version",
  configHash: "com.docker.compose.config-hash",
  oneoff: "com.docker.compose.oneoff",
} as const;

export const AA_PANEL_LABEL = "createdBy";
export const AA_PANEL_MARKER = "bt_apps";

export function getComposeInfo(labels: Record<string, string>): ComposeInfo {
  const configFiles = parseConfigFiles(labels[COMPOSE_LABELS.configFiles]);
  return {
    project: labels[COMPOSE_LABELS.project] ?? null,
    service: labels[COMPOSE_LABELS.service] ?? null,
    workingDir: labels[COMPOSE_LABELS.workingDir] ?? null,
    configFiles,
    composeFile: configFiles.length > 0 ? configFiles[0] : null,
    version: labels[COMPOSE_LABELS.version] ?? null,
  };
}

export function parseConfigFiles(value: string | undefined | null): string[] {
  if (!value) return [];
  return value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function isAapanelManaged(labels: Record<string, string>): boolean {
  return labels[AA_PANEL_LABEL] === AA_PANEL_MARKER;
}

export function classifySource(labels: Record<string, string>): AppSource {
  const hasCompose = Boolean(labels[COMPOSE_LABELS.project]);
  const aapanel = isAapanelManaged(labels);
  if (hasCompose && aapanel) return "aapanel";
  if (hasCompose) return "compose";
  if (aapanel) return "aapanel";
  return "standalone";
}

export function appSourceLabel(source: AppSource, hasCompose: boolean): string {
  switch (source) {
    case "aapanel":
      return hasCompose ? "aaPanel / Docker Compose" : "aaPanel / Standalone";
    case "compose":
      return "Docker Compose";
    case "standalone":
      return "Standalone Docker";
    default:
      return "Unknown";
  }
}