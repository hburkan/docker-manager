export type ProviderSource = "mock" | "docker";

export type ContainerState =
  | "created"
  | "running"
  | "paused"
  | "restarting"
  | "exited"
  | "removing"
  | "dead"
  | "unknown";

export type HealthStatus = "healthy" | "unhealthy" | "starting" | "none";

export type AppSource = "aapanel" | "compose" | "standalone" | "unknown";

export interface PortMapping {
  ip: string;
  publicPort: number | null;
  privatePort: number;
  type: "tcp" | "udp" | "sctp";
}

export type MountType = "bind" | "volume" | "tmpfs" | "image" | "npipe" | "cluster";

export interface ContainerMount {
  type: MountType;
  name: string | null;
  source: string | null;
  destination: string;
  mode: string | null;
  rw: boolean;
}

export interface ComposeInfo {
  project: string | null;
  service: string | null;
  workingDir: string | null;
  configFiles: string[];
  composeFile: string | null;
  version: string | null;
}

export interface Container {
  id: string;
  shortId: string;
  name: string;
  image: string;
  imageId: string;
  repository: string | null;
  imageTag: string | null;
  command: string | null;
  created: string;
  startedAt: string | null;
  finishedAt: string | null;
  exitCode: number | null;
  state: ContainerState;
  status: string;
  running: boolean;
  health: HealthStatus;
  ports: PortMapping[];
  mounts: ContainerMount[];
  labels: Record<string, string>;
  env: Record<string, string>;
  networks: string[];
  compose: ComposeInfo;
  source: AppSource;
  version: string | null;
  restarts: number;
  cpuUsage: number | null;
  memoryUsageBytes: number | null;
  memoryLimitBytes: number | null;
  memoryPercent: number | null;
}

export interface ContainerStats {
  containerId: string;
  cpuUsage: number | null;
  memoryUsageBytes: number | null;
  memoryLimitBytes: number | null;
  memoryPercent: number | null;
  networkRxBytes: number | null;
  networkTxBytes: number | null;
  blockReadBytes: number | null;
  blockWriteBytes: number | null;
  pids: number | null;
  timestamp: string;
}

export type LogStream = "stdout" | "stderr" | "unknown";

export interface ContainerLog {
  timestamp: string | null;
  stream: LogStream;
  message: string;
}

export interface LogOptions {
  lines?: number;
  timestamps?: boolean;
  stream?: "all" | "stdout" | "stderr";
}

export interface Image {
  id: string;
  shortId: string;
  repository: string | null;
  tag: string | null;
  repoTags: string[];
  digest: string | null;
  created: string;
  sizeBytes: number;
  containers: number;
}

export interface Volume {
  name: string;
  driver: string;
  mountpoint: string;
  scope: "local" | "global";
  labels: Record<string, string>;
  containers: string[];
  createdAt: string | null;
}

export interface NetworkContainer {
  id: string;
  name: string;
  ipv4: string | null;
  ipv6: string | null;
}

export interface DockerNetwork {
  id: string;
  name: string;
  driver: string;
  scope: string;
  internal: boolean;
  attachable: boolean;
  ipv6: boolean;
  containers: NetworkContainer[];
  createdAt: string | null;
}

export interface DockerSystemInfo {
  serverVersion: string;
  apiVersion: string | null;
  osType: string | null;
  operatingSystem: string | null;
  kernelVersion: string | null;
  arch: string | null;
  hostname: string;
  cpuCount: number;
  totalMemoryBytes: number;
  containers: number;
  runningContainers: number;
  pausedContainers: number;
  stoppedContainers: number;
  images: number;
  storageDriver: string | null;
  dockerRootDir: string | null;
  uptimeSeconds: number | null;
  securityOptions: string[];
}

export interface ComposeService {
  name: string;
  containerId: string;
  containerName: string;
  image: string;
  version: string | null;
  state: ContainerState;
  health: HealthStatus;
  running: boolean;
  ports: PortMapping[];
}

export type ComposeProjectStatus = "running" | "partial" | "stopped" | "degraded";

export interface ComposeProject {
  name: string;
  workingDir: string | null;
  configFiles: string[];
  composeFile: string | null;
  version: string | null;
  source: AppSource;
  services: ComposeService[];
  containerCount: number;
  runningCount: number;
  status: ComposeProjectStatus;
}

export interface ApiEnvelope<T> {
  data: T;
  meta: {
    timestamp: string;
    source: ProviderSource;
  };
}

export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    detail?: string;
  };
}