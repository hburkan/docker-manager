import { classifySource, getComposeInfo } from "./labels";
import { redactRecord, redactSensitiveTokens } from "./redact";
import type {
  ComposeInfo,
  Container,
  ContainerLog,
  ContainerMount,
  ContainerState,
  ContainerStats,
  DockerNetwork,
  DockerSystemInfo,
  HealthStatus,
  Image,
  LogStream,
  MountType,
  NetworkContainer,
  PortMapping,
  Volume,
} from "./types";

export interface RawPort {
  IP?: string;
  PublicPort?: number;
  PrivatePort: number;
  Type: string;
}

export interface RawMount {
  Type: string;
  Name?: string;
  Source?: string;
  Destination: string;
  Mode?: string;
  RW?: boolean;
  Driver?: string;
}

export interface RawContainerSummary {
  Id: string;
  Names: string[];
  Image: string;
  ImageID: string;
  Command: string;
  Created: number;
  Ports: RawPort[];
  Labels: Record<string, string>;
  State: string;
  Status: string;
  HostConfig?: { NetworkMode?: string };
  NetworkSettings?: { Networks?: Record<string, { IPAddress?: string }> };
  Mounts?: RawMount[];
}

export interface RawContainerInspect {
  Id: string;
  Name: string;
  Created: string;
  Image: string;
  RestartCount?: number;
  Config?: {
    Image?: string;
    Cmd?: string[];
    Env?: string[];
    Labels?: Record<string, string>;
  };
  State?: {
    Status?: string;
    Running?: boolean;
    Paused?: boolean;
    Restarting?: boolean;
    ExitCode?: number;
    StartedAt?: string;
    FinishedAt?: string;
    Health?: { Status?: string };
  };
  HostConfig?: { NetworkMode?: string };
  NetworkSettings?: {
    Networks?: Record<string, { IPAddress?: string }>;
    Ports?: Record<string, { HostIp?: string; HostPort?: string }[]>;
  };
  Mounts?: RawMount[];
}

export interface RawSystemInfo {
  ServerVersion: string;
  ApiVersion?: string;
  OSType?: string;
  OperatingSystem?: string;
  KernelVersion?: string;
  Architecture?: string;
  Name: string;
  NCPU?: number;
  MemTotal?: number;
  Containers?: number;
  ContainersRunning?: number;
  ContainersPaused?: number;
  ContainersStopped?: number;
  Images?: number;
  Driver?: string;
  DockerRootDir?: string;
  SecurityOptions?: string[];
}

export interface RawImage {
  Id: string;
  RepoTags?: string[] | null;
  RepoDigests?: string[] | null;
  Created: number;
  Size: number;
  Labels?: Record<string, string>;
}

export interface RawVolume {
  Name: string;
  Driver: string;
  Mountpoint: string;
  Scope?: string;
  Labels?: Record<string, string>;
  CreatedAt?: string;
}

export interface RawNetwork {
  Id: string;
  Name: string;
  Driver: string;
  Scope?: string;
  Internal?: boolean;
  Attachable?: boolean;
  EnableIPv6?: boolean;
  Created?: string;
  Containers?: Record<
    string,
    { Name?: string; IPv4Address?: string; IPv6Address?: string }
  >;
}

export interface RawStats {
  read?: string;
  cpu_stats?: {
    online_cpus?: number;
    cpu_usage?: { total_usage?: number };
    system_cpu_usage?: number;
  };
  precpu_stats?: {
    cpu_usage?: { total_usage?: number };
    system_cpu_usage?: number;
  };
  memory_stats?: {
    usage?: number;
    limit?: number;
    stats?: { inactive_file?: number };
  };
  networks?: Record<string, { rx_bytes?: number; tx_bytes?: number }>;
  blkio_stats?: {
    io_service_bytes_recursive?: { op?: string; value?: number }[];
  };
  pids_stats?: { current?: number };
}

const KNOWN_STATES: ContainerState[] = [
  "created",
  "running",
  "paused",
  "restarting",
  "exited",
  "removing",
  "dead",
];

export function normalizeState(raw: string | undefined | null): ContainerState {
  const value = raw?.toLowerCase() ?? "";
  if (KNOWN_STATES.includes(value as ContainerState)) return value as ContainerState;
  return "unknown";
}

export function normalizePortType(raw: string): PortMapping["type"] {
  if (raw === "udp") return "udp";
  if (raw === "sctp") return "sctp";
  return "tcp";
}

export function splitImageRef(image: string): { repository: string | null; tag: string | null } {
  if (!image) return { repository: null, tag: null };
  if (image.startsWith("sha256:")) return { repository: null, tag: null };
  const [repoPart] = image.split("@");
  if (image.includes("@")) {
    return { repository: repoPart || null, tag: null };
  }
  const lastColon = repoPart.lastIndexOf(":");
  if (lastColon === -1) return { repository: repoPart, tag: null };
  const after = repoPart.slice(lastColon + 1);
  if (after.includes("/")) {
    return { repository: repoPart, tag: null };
  }
  return { repository: repoPart.slice(0, lastColon), tag: after };
}

const VERSION_ENV_KEYS = [
  "N8N_VERSION",
  "STRAPI_VERSION",
  "POSTGRES_VERSION",
  "REDIS_VERSION",
  "MARIADB_VERSION",
  "UPTIME_KUMA_VERSION",
  "APP_VERSION",
  "VERSION",
];

export function resolveVersion(
  image: string,
  env: Record<string, string> = {}
): string | null {
  for (const key of VERSION_ENV_KEYS) {
    const value = env[key];
    if (value && value.trim()) return value.trim();
  }
  for (const [key, value] of Object.entries(env)) {
    if (value && key.endsWith("_VERSION") && !key.startsWith("NODE_")) return value;
  }
  const { tag } = splitImageRef(image);
  if (tag && tag !== "latest" && tag !== "dev" && !tag.startsWith("sha256:")) return tag;
  return null;
}

function parseEnvArray(env: string[] | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  for (const entry of env ?? []) {
    const idx = entry.indexOf("=");
    if (idx === -1) continue;
    result[entry.slice(0, idx)] = entry.slice(idx + 1);
  }
  return result;
}

export function parseHealthFromStatus(status: string): HealthStatus {
  const paren = status.match(/\(([^)]+)\)$/);
  if (!paren) return "none";
  const value = paren[1].trim().toLowerCase();
  if (value === "healthy") return "healthy";
  if (value === "unhealthy") return "unhealthy";
  if (value.startsWith("health:")) return "starting";
  if (value === "starting") return "starting";
  return "none";
}

function normalizeHealth(raw: string | undefined | null): HealthStatus {
  const value = raw?.toLowerCase();
  if (value === "healthy" || value === "unhealthy" || value === "starting") return value;
  return "none";
}

function normalizeMount(raw: RawMount): ContainerMount {
  const type = (raw.Type?.toLowerCase() ?? "volume") as MountType;
  return {
    type,
    name: raw.Name ?? null,
    source: raw.Source ?? null,
    destination: raw.Destination,
    mode: raw.Mode ?? null,
    rw: raw.RW ?? true,
  };
}

function normalizePorts(raw: RawPort[] | undefined): PortMapping[] {
  return (raw ?? []).map((p) => ({
    ip: p.IP ?? "",
    publicPort: p.PublicPort ?? null,
    privatePort: p.PrivatePort,
    type: normalizePortType(p.Type),
  }));
}

function normalizeNetworks(
  raw: Record<string, { IPAddress?: string }> | undefined
): string[] {
  return Object.keys(raw ?? {});
}

export function normalizePortsFromSettings(
  ports: Record<string, { HostIp?: string; HostPort?: string }[]> | undefined
): PortMapping[] {
  const result: PortMapping[] = [];
  for (const [key, bindings] of Object.entries(ports ?? {})) {
    const [privatePort, type] = key.split("/");
    const privatePortNum = Number(privatePort);
    const bindingsList = bindings ?? [];
    if (bindingsList.length === 0) {
      result.push({
        ip: "",
        publicPort: null,
        privatePort: privatePortNum,
        type: normalizePortType(type),
      });
    } else {
      for (const b of bindingsList) {
        result.push({
          ip: b.HostIp ?? "",
          publicPort: b.HostPort ? Number(b.HostPort) : null,
          privatePort: privatePortNum,
          type: normalizePortType(type),
        });
      }
    }
  }
  return result;
}

export function normalizeContainerSummary(raw: RawContainerSummary): Container {
  const labels = raw.Labels ?? {};
  const image = raw.Image ?? "";
  const state = normalizeState(raw.State);
  const { repository, tag } = splitImageRef(image);
  const compose = getComposeInfo(labels);
  return {
    id: raw.Id,
    shortId: raw.Id.slice(0, 12),
    name: raw.Names?.[0]?.replace(/^\//, "") ?? raw.Id.slice(0, 12),
    image,
    imageId: raw.ImageID ?? "",
    repository,
    imageTag: tag,
    command: redactSensitiveTokens(raw.Command || null),
    created: new Date(raw.Created * 1000).toISOString(),
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    state,
    status: raw.Status ?? "",
    running: state === "running",
    health: parseHealthFromStatus(raw.Status ?? ""),
    ports: normalizePorts(raw.Ports),
    mounts: (raw.Mounts ?? []).map(normalizeMount),
    labels: redactRecord(labels),
    env: {},
    networks: normalizeNetworks(raw.NetworkSettings?.Networks),
    compose,
    source: classifySource(labels),
    version: resolveVersion(image),
    restarts: 0,
    cpuUsage: null,
    memoryUsageBytes: null,
    memoryLimitBytes: null,
    memoryPercent: null,
  };
}

export function normalizeContainerInspect(raw: RawContainerInspect): Container {
  const labels = raw.Config?.Labels ?? {};
  const image = raw.Config?.Image ?? "";
  const state = normalizeState(raw.State?.Status);
  const { repository, tag } = splitImageRef(image);
  const env = parseEnvArray(raw.Config?.Env);
  const compose: ComposeInfo = getComposeInfo(labels);
  return {
    id: raw.Id,
    shortId: raw.Id.slice(0, 12),
    name: raw.Name?.replace(/^\//, "") ?? raw.Id.slice(0, 12),
    image,
    imageId: raw.Image ?? "",
    repository,
    imageTag: tag,
    command: redactSensitiveTokens(raw.Config?.Cmd?.join(" ") ?? null),
    created: new Date(raw.Created).toISOString(),
    startedAt: raw.State?.StartedAt || null,
    finishedAt: raw.State?.FinishedAt || null,
    exitCode: raw.State?.ExitCode ?? null,
    state,
    status: "",
    running: state === "running",
    health: normalizeHealth(raw.State?.Health?.Status),
    ports: normalizePortsFromSettings(raw.NetworkSettings?.Ports),
    mounts: (raw.Mounts ?? []).map(normalizeMount),
    labels: redactRecord(labels),
    env: redactRecord(env),
    networks: normalizeNetworks(raw.NetworkSettings?.Networks),
    compose,
    source: classifySource(labels),
    version: resolveVersion(image, env),
    restarts: raw.RestartCount ?? 0,
    cpuUsage: null,
    memoryUsageBytes: null,
    memoryLimitBytes: null,
    memoryPercent: null,
  };
}

export function normalizeStats(raw: RawStats, containerId: string): ContainerStats {
  const cpu = raw.cpu_stats?.cpu_usage?.total_usage ?? 0;
  const preCpu = raw.precpu_stats?.cpu_usage?.total_usage ?? 0;
  const systemCpu = raw.cpu_stats?.system_cpu_usage ?? 0;
  const preSystemCpu = raw.precpu_stats?.system_cpu_usage ?? 0;
  const onlineCpus = raw.cpu_stats?.online_cpus ?? 1;

  const cpuDelta = cpu - preCpu;
  const systemDelta = systemCpu - preSystemCpu;
  const cpuUsage =
    systemDelta > 0 && cpuDelta >= 0 ? (cpuDelta / systemDelta) * onlineCpus * 100 : null;

  const memory = raw.memory_stats ?? {};
  const memoryUsageBytes =
    memory.usage != null && memory.stats?.inactive_file != null
      ? Math.max(0, memory.usage - memory.stats.inactive_file)
      : memory.usage ?? null;
  const memoryLimitBytes = memory.limit ?? null;
  const memoryPercent =
    memoryUsageBytes != null && memoryLimitBytes != null && memoryLimitBytes > 0
      ? (memoryUsageBytes / memoryLimitBytes) * 100
      : null;

  let networkRxBytes = null;
  let networkTxBytes = null;
  if (raw.networks) {
    let rx = 0;
    let tx = 0;
    for (const iface of Object.values(raw.networks)) {
      rx += iface.rx_bytes ?? 0;
      tx += iface.tx_bytes ?? 0;
    }
    if (rx > 0 || tx > 0) {
      networkRxBytes = rx;
      networkTxBytes = tx;
    }
  }

  let blockReadBytes = null;
  let blockWriteBytes = null;
  const io = raw.blkio_stats?.io_service_bytes_recursive;
  if (io && io.length > 0) {
    let read = 0;
    let write = 0;
    for (const entry of io) {
      if (entry.op === "Read") read += entry.value ?? 0;
      if (entry.op === "Write") write += entry.value ?? 0;
    }
    if (read > 0) blockReadBytes = read;
    if (write > 0) blockWriteBytes = write;
  }

  return {
    containerId,
    cpuUsage: cpuUsage != null && cpuUsage >= 0 ? Math.min(cpuUsage, 100) : null,
    memoryUsageBytes,
    memoryLimitBytes,
    memoryPercent: memoryPercent != null ? Math.min(memoryPercent, 100) : null,
    networkRxBytes,
    networkTxBytes,
    blockReadBytes,
    blockWriteBytes,
    pids: raw.pids_stats?.current ?? null,
    timestamp: raw.read ?? new Date().toISOString(),
  };
}

export function normalizeImage(raw: RawImage): Image {
  const repoTags = raw.RepoTags?.filter(Boolean) ?? [];
  const first = repoTags[0] ?? null;
  const { repository, tag } = first ? splitImageRef(first) : { repository: null, tag: null };
  const digest = raw.RepoDigests?.[0]?.split("@")[1] ?? null;
  return {
    id: raw.Id,
    shortId: raw.Id.replace(/^sha256:/, "").slice(0, 12),
    repository,
    tag,
    repoTags,
    digest,
    created: new Date(raw.Created * 1000).toISOString(),
    sizeBytes: raw.Size,
    containers: 0,
  };
}

export function normalizeVolume(raw: RawVolume): Volume {
  return {
    name: raw.Name,
    driver: raw.Driver,
    mountpoint: raw.Mountpoint,
    scope: (raw.Scope === "global" ? "global" : "local") as Volume["scope"],
    labels: raw.Labels ?? {},
    containers: [],
    createdAt: raw.CreatedAt ? new Date(raw.CreatedAt).toISOString() : null,
  };
}

function parseAddress(value: string | undefined): string | null {
  if (!value) return null;
  const ip = value.split("/")[0];
  return ip || null;
}

export function normalizeNetwork(raw: RawNetwork): DockerNetwork {
  const containers: NetworkContainer[] = [];
  for (const [id, c] of Object.entries(raw.Containers ?? {})) {
    containers.push({
      id,
      name: c.Name ?? id.slice(0, 12),
      ipv4: parseAddress(c.IPv4Address),
      ipv6: parseAddress(c.IPv6Address),
    });
  }
  return {
    id: raw.Id,
    name: raw.Name,
    driver: raw.Driver,
    scope: raw.Scope ?? "local",
    internal: raw.Internal ?? false,
    attachable: raw.Attachable ?? false,
    ipv6: raw.EnableIPv6 ?? false,
    containers,
    createdAt: raw.Created ? new Date(raw.Created).toISOString() : null,
  };
}

export function normalizeSystemInfo(raw: RawSystemInfo): DockerSystemInfo {
  return {
    serverVersion: raw.ServerVersion ?? "",
    apiVersion: raw.ApiVersion ?? null,
    osType: raw.OSType ?? null,
    operatingSystem: raw.OperatingSystem ?? null,
    kernelVersion: raw.KernelVersion ?? null,
    arch: raw.Architecture ?? null,
    hostname: raw.Name ?? "",
    cpuCount: raw.NCPU ?? 0,
    totalMemoryBytes: raw.MemTotal ?? 0,
    containers: raw.Containers ?? 0,
    runningContainers: raw.ContainersRunning ?? 0,
    pausedContainers: raw.ContainersPaused ?? 0,
    stoppedContainers: raw.ContainersStopped ?? 0,
    images: raw.Images ?? 0,
    storageDriver: raw.Driver ?? null,
    dockerRootDir: raw.DockerRootDir ?? null,
    uptimeSeconds: null,
    securityOptions: raw.SecurityOptions ?? [],
  };
}

export function enrichImages(images: Image[], containers: Container[]): Image[] {
  const counts = new Map<string, number>();
  for (const c of containers) {
    if (!c.imageId) continue;
    counts.set(c.imageId, (counts.get(c.imageId) ?? 0) + 1);
  }
  return images.map((img) => ({
    ...img,
    containers: counts.get(img.id) ?? counts.get(`sha256:${img.id.replace(/^sha256:/, "")}`) ?? 0,
  }));
}

export function enrichVolumes(volumes: Volume[], containers: Container[]): Volume[] {
  const byName = new Map<string, string[]>();
  for (const c of containers) {
    for (const m of c.mounts) {
      if (m.type === "volume" && m.name) {
        const list = byName.get(m.name) ?? [];
        if (!list.includes(c.name)) list.push(c.name);
        byName.set(m.name, list);
      }
    }
  }
  return volumes.map((v) => ({ ...v, containers: byName.get(v.name) ?? [] }));
}

export function demuxDockerLogs(
  buffer: Buffer,
  timestamps: boolean
): ContainerLog[] {
  const logs: ContainerLog[] = [];
  let offset = 0;
  while (offset + 8 <= buffer.length) {
    const streamType = buffer[offset];
    const size = buffer.readUInt32BE(offset + 4);
    offset += 8;
    if (offset + size > buffer.length) break;
    const chunk = buffer.subarray(offset, offset + size);
    offset += size;
    const stream: LogStream = streamType === 2 ? "stderr" : streamType === 1 ? "stdout" : "unknown";
    let text = chunk.toString("utf8").replace(/\r?\n$/, "");
    let timestamp: string | null = null;
    if (timestamps) {
      const spaceIdx = text.indexOf(" ");
      if (spaceIdx !== -1) {
        const candidate = text.slice(0, spaceIdx);
        if (!Number.isNaN(Date.parse(candidate))) {
          timestamp = candidate;
          text = text.slice(spaceIdx + 1);
        }
      }
    }
    if (text.length > 0) {
      logs.push({ timestamp, stream, message: text });
    }
  }
  if (logs.length === 0) {
    return [{ timestamp: null, stream: "stdout", message: "" }];
  }
  return logs;
}

export function appendContainerPorts(
  container: Container,
  ports: PortMapping[]
): Container {
  return { ...container, ports };
}