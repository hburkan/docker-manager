import { BaseDockerProvider } from "./base-provider";
import { notFoundError } from "./errors";
import {
  logTemplateFor,
  MOCK_MEMORY_LIMIT_DEFAULT,
  MOCK_RAW_CONTAINERS,
  MOCK_RAW_IMAGES,
  MOCK_RAW_NETWORKS,
  MOCK_RAW_SYSTEM_INFO,
  MOCK_RAW_VOLUMES,
  MOCK_SEED_DATASETS,
  MOCK_STATS_SEEDS,
  mockUptime,
} from "./mock-data";
import {
  enrichImages,
  enrichVolumes,
  normalizeContainerInspect,
  normalizeImage,
  normalizeNetwork,
  normalizeSystemInfo,
  normalizeVolume,
  type RawImage,
} from "./normalize";
import type {
  Container,
  ContainerLog,
  ContainerStats,
  DockerNetwork,
  DockerSystemInfo,
  Image,
  LogOptions,
  LogStream,
  Volume,
} from "./types";

function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function jitter(input: string, magnitude = 0.06): number {
  const bucket = Math.floor(Date.now() / 30000);
  const h = hashString(`${input}:${bucket}`);
  return 1 + (h % 1000) / 1000 * magnitude * 2 - magnitude;
}

function matchContainer(containers: Container[], id: string): Container | null {
  const normalized = id.toLowerCase();
  return (
    containers.find((c) => c.id === normalized || c.id.startsWith(normalized)) ?? null
  );
}

function buildStats(name: string, containerId: string, running: boolean): ContainerStats | null {
  if (!running) return null;
  const seed = MOCK_STATS_SEEDS[name] ?? {
    cpuPercent: 0.5,
    memoryUsageBytes: 128849018,
    memoryLimitBytes: MOCK_MEMORY_LIMIT_DEFAULT,
    networkRxBytes: 0,
    networkTxBytes: 0,
    blockReadBytes: 0,
    blockWriteBytes: 0,
    pids: 5,
  };
  const cpu = Math.max(0, seed.cpuPercent * jitter(name, 0.4));
  const memoryUsageBytes = Math.min(
    seed.memoryLimitBytes,
    Math.round(seed.memoryUsageBytes * jitter(name, 0.08))
  );
  const memoryLimitBytes = seed.memoryLimitBytes;
  return {
    containerId,
    cpuUsage: cpu >= 0.01 ? Number(cpu.toFixed(2)) : 0,
    memoryUsageBytes,
    memoryLimitBytes,
    memoryPercent: memoryLimitBytes > 0 ? (memoryUsageBytes / memoryLimitBytes) * 100 : null,
    networkRxBytes: seed.networkRxBytes > 0 ? Math.round(seed.networkRxBytes * jitter(name, 0.03)) : 0,
    networkTxBytes: seed.networkTxBytes > 0 ? Math.round(seed.networkTxBytes * jitter(name, 0.03)) : 0,
    blockReadBytes: seed.blockReadBytes,
    blockWriteBytes: seed.blockWriteBytes,
    pids: seed.pids,
    timestamp: new Date().toISOString(),
  };
}

function generateLogs(container: Container, options: LogOptions = {}): ContainerLog[] {
  const lines = Math.min(Math.max(options.lines ?? 100, 1), 5000);
  const templates = logTemplateFor(container.name);
  const running = container.running;
  const anchor = running
    ? Date.now()
    : (container.finishedAt ? new Date(container.finishedAt).getTime() : Date.now() - 3600000);

  const logs: ContainerLog[] = [];
  const stepMs = 1200 + (hashString(container.name) % 2000);

  for (let i = 0; i < lines; i++) {
    const template = templates[(hashString(`${container.name}:${i}`) + i) % templates.length];
    const ts = anchor - (lines - 1 - i) * stepMs;
    const isError = /ERROR|WARNING|FATAL|WARN/.test(template);
    const stream: LogStream = isError ? "stderr" : "stdout";
    let message = template;
    if (i % 9 === 0) {
      message = `${template} (iteration ${i + 1})`;
    }
    logs.push({ timestamp: new Date(ts).toISOString(), stream, message });
  }
  return logs;
}

export class MockDockerProvider extends BaseDockerProvider {
  readonly source = "mock" as const;

  private seed: string | null;
  private containers: Container[] | null = null;
  private images: Image[] | null = null;
  private volumes: Volume[] | null = null;
  private networks: DockerNetwork[] | null = null;
  private systemInfo: DockerSystemInfo | null = null;

  constructor(opts: { seed?: string } = {}) {
    super();
    this.seed = opts.seed ?? null;
  }

  private getContainers(): Container[] {
    if (!this.containers) {
      const dataset = this.seed ? MOCK_SEED_DATASETS[this.seed] : undefined;
      const raw = dataset?.containers ?? MOCK_RAW_CONTAINERS;
      this.containers = raw.map((rawContainer) => {
        const container = normalizeContainerInspect(rawContainer);
        const stats = buildStats(container.name, container.id, container.running);
        return {
          ...container,
          cpuUsage: stats?.cpuUsage ?? null,
          memoryUsageBytes: stats?.memoryUsageBytes ?? null,
          memoryLimitBytes: stats?.memoryLimitBytes ?? null,
          memoryPercent: stats?.memoryPercent ?? null,
        };
      });
    }
    return this.containers;
  }

  private getImages(): Image[] {
    if (!this.images) {
      const dataset = this.seed ? MOCK_SEED_DATASETS[this.seed] : undefined;
      let rawImages = MOCK_RAW_IMAGES;
      if (dataset) {
        rawImages = dataset.containers.map((raw) => {
          const imageName = raw.Config?.Image ?? "unknown";
          const imageId = raw.Id ?? imageName;
          return {
            Id: `sha256:${imageId}`,
            RepoTags: [imageName],
            RepoDigests: [`${imageName}@sha256:${imageId}`],
            Created: Math.floor(Date.now() / 1000) - 3 * 86400,
            Size: 100000000,
          } as RawImage;
        });
      }
      this.images = enrichImages(rawImages.map(normalizeImage), this.getContainers());
    }
    return this.images;
  }

  private getVolumes(): Volume[] {
    if (!this.volumes) {
      this.volumes = MOCK_RAW_VOLUMES.map(normalizeVolume);
      this.volumes = enrichVolumes(this.volumes, this.getContainers());
    }
    return this.volumes;
  }

  private getNetworks(): DockerNetwork[] {
    if (!this.networks) {
      this.networks = MOCK_RAW_NETWORKS.map(normalizeNetwork);
    }
    return this.networks;
  }

  private computeSystemInfo(): DockerSystemInfo {
    if (!this.systemInfo) {
      const dataset = this.seed ? MOCK_SEED_DATASETS[this.seed] : undefined;
      const containers = this.getContainers();
      const running = containers.filter((c) => c.running).length;
      const paused = containers.filter((c) => c.state === "paused").length;
      if (dataset) {
        this.systemInfo = {
          ...normalizeSystemInfo(MOCK_RAW_SYSTEM_INFO),
          hostname: dataset.hostname,
          serverVersion: "28.0.0",
          osType: "linux",
          arch: "amd64",
          containers: containers.length,
          runningContainers: running,
          pausedContainers: paused,
          stoppedContainers: containers.length - running - paused,
          images: this.getImages().length,
          uptimeSeconds: mockUptime(),
        };
        return this.systemInfo;
      }
      this.systemInfo = {
        ...normalizeSystemInfo(MOCK_RAW_SYSTEM_INFO),
        containers: containers.length,
        runningContainers: running,
        pausedContainers: paused,
        stoppedContainers: containers.length - running - paused,
        images: this.getImages().length,
        uptimeSeconds: mockUptime(),
      };
    }
    return this.systemInfo;
  }

  async getSystemInfo(): Promise<DockerSystemInfo> {
    return this.computeSystemInfo();
  }

  async listContainers(): Promise<Container[]> {
    return this.getContainers();
  }

  async getContainer(id: string): Promise<Container | null> {
    const container = matchContainer(this.getContainers(), id);
    if (!container) return null;
    const stats = buildStats(container.name, container.id, container.running);
    return {
      ...container,
      cpuUsage: stats?.cpuUsage ?? null,
      memoryUsageBytes: stats?.memoryUsageBytes ?? null,
      memoryLimitBytes: stats?.memoryLimitBytes ?? null,
      memoryPercent: stats?.memoryPercent ?? null,
    };
  }

  async getContainerStats(id: string): Promise<ContainerStats | null> {
    const container = matchContainer(this.getContainers(), id);
    if (!container) {
      throw notFoundError("container", id);
    }
    return buildStats(container.name, container.id, container.running);
  }

  async getContainerLogs(id: string, options?: LogOptions): Promise<ContainerLog[]> {
    const container = matchContainer(this.getContainers(), id);
    if (!container) {
      throw notFoundError("container", id);
    }
    let logs = generateLogs(container, options);
    if (options?.stream === "stdout") logs = logs.filter((l) => l.stream === "stdout");
    if (options?.stream === "stderr") logs = logs.filter((l) => l.stream === "stderr");
    if (options?.timestamps === false) {
      logs = logs.map((l) => ({ ...l, timestamp: null }));
    }
    return logs;
  }

  async listImages(): Promise<Image[]> {
    return this.getImages();
  }

  async listVolumes(): Promise<Volume[]> {
    return this.getVolumes();
  }

  async listNetworks(): Promise<DockerNetwork[]> {
    return this.getNetworks();
  }
}