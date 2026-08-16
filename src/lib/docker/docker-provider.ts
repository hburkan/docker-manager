import Docker from "dockerode";
import { BaseDockerProvider } from "./base-provider";
import { DockerProviderError, notFoundError } from "./errors";
import type { DockerEngineOptions } from "./connections/types";
import {
  demuxDockerLogs,
  enrichImages,
  enrichVolumes,
  normalizeContainerInspect,
  normalizeContainerSummary,
  normalizeImage,
  normalizeNetwork,
  normalizeStats,
  normalizeSystemInfo,
  normalizeVolume,
  type RawContainerInspect,
  type RawContainerSummary,
  type RawImage,
  type RawNetwork,
  type RawStats,
  type RawSystemInfo,
  type RawVolume,
} from "./normalize";
import type {
  Container,
  ContainerLog,
  ContainerStats,
  DockerNetwork,
  DockerSystemInfo,
  Image,
  LogOptions,
  Volume,
} from "./types";

const STATS_TTL_MS = 3000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

class TtlCache<T> {
  private store = new Map<string, CacheEntry<T>>();

  get(key: string, ttlMs: number, produce: () => Promise<T>): Promise<T> {
    const now = Date.now();
    const entry = this.store.get(key);
    if (entry && entry.expiresAt > now) return Promise.resolve(entry.value);
    return produce().then((value) => {
      this.store.set(key, { value, expiresAt: now + ttlMs });
      return value;
    });
  }

  clear(): void {
    this.store.clear();
  }
}

function connectionError(e: unknown): DockerProviderError {
  const err = e as { code?: string; message?: string };
  const code = err?.code;
  if (
    code === "ENOENT" ||
    code === "ECONNREFUSED" ||
    code === "ECONNRESET" ||
    code === "ENOTFOUND" ||
    code === "EPIPE" ||
    code === "EACCES" ||
    code === "EHOSTUNREACH"
  ) {
    return new DockerProviderError(
      "DOCKER_UNAVAILABLE",
      "Unable to connect to Docker Engine.",
      err?.message ?? String(e),
      503
    );
  }
  return new DockerProviderError(
    "INTERNAL_ERROR",
    "Unexpected Docker Engine error.",
    err?.message ?? String(e),
    500
  );
}

function isStatusCode(e: unknown, status: number): boolean {
  return (e as { statusCode?: number })?.statusCode === status;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-fA-F0-9]/g, "").toLowerCase();
}

export class DockerEngineProvider extends BaseDockerProvider {
  readonly source = "docker" as const;

  private docker: Docker;
  private statsCache = new TtlCache<ContainerStats | null>();

  constructor(opts: DockerEngineOptions = {}) {
    super();
    if (opts.socketPath || opts.host || opts.protocol) {
      this.docker = new Docker({
        ...(opts.socketPath ? { socketPath: opts.socketPath } : {}),
        ...(opts.host ? { host: opts.host } : {}),
        ...(opts.port ? { port: opts.port } : {}),
        ...(opts.protocol ? { protocol: opts.protocol } : {}),
        ...(opts.ca !== undefined ? { ca: opts.ca } : {}),
        ...(opts.cert !== undefined ? { cert: opts.cert } : {}),
        ...(opts.key !== undefined ? { key: opts.key } : {}),
        ...(opts.rejectUnauthorized !== undefined ? { rejectUnauthorized: opts.rejectUnauthorized } : {}),
      });
    } else {
      const socketPath = process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock";
      this.docker = new Docker(
        process.env.DOCKER_HOST
          ? { host: process.env.DOCKER_HOST, port: Number(process.env.DOCKER_PORT ?? 2375) }
          : { socketPath }
      );
    }
  }

  private async getContainerRaw(id: string) {
    try {
      return await this.docker.getContainer(sanitizeId(id)).inspect();
    } catch (e) {
      if (isStatusCode(e, 404)) throw notFoundError("container", id);
      throw connectionError(e);
    }
  }

  async getSystemInfo(): Promise<DockerSystemInfo> {
    try {
      const info = await this.docker.info();
      return normalizeSystemInfo(info as RawSystemInfo);
    } catch (e) {
      throw connectionError(e);
    }
  }

  async listContainers(): Promise<Container[]> {
    try {
      const list = await this.docker.listContainers({ all: true });
      const containers = list.map((raw) =>
        normalizeContainerSummary(raw as unknown as RawContainerSummary)
      );
      return this.enrichWithStats(containers);
    } catch (e) {
      throw connectionError(e);
    }
  }

  private async enrichWithStats(containers: Container[]): Promise<Container[]> {
    const running = containers.filter((c) => c.running);
    const stats = await Promise.all(
      running.map((c) => this.getContainerStatsCached(c.id))
    );
    const byId = new Map<string, ContainerStats | null>();
    running.forEach((c, i) => byId.set(c.id, stats[i]));

    return containers.map((c) => {
      const s = byId.get(c.id);
      return s
        ? {
            ...c,
            cpuUsage: s.cpuUsage,
            memoryUsageBytes: s.memoryUsageBytes,
            memoryLimitBytes: s.memoryLimitBytes,
            memoryPercent: s.memoryPercent,
          }
        : c;
    });
  }

  private async getContainerStatsCached(id: string): Promise<ContainerStats | null> {
    return this.statsCache.get(`stats:${id}`, STATS_TTL_MS, async () => {
      try {
        const raw = await this.docker.getContainer(sanitizeId(id)).stats({ stream: false });
        return normalizeStats(raw as unknown as RawStats, id);
      } catch {
        return null;
      }
    });
  }

  async getContainer(id: string): Promise<Container | null> {
    try {
      const raw = await this.getContainerRaw(id);
      return normalizeContainerInspect(raw as unknown as RawContainerInspect);
    } catch (e) {
      if (e instanceof DockerProviderError && e.status === 404) return null;
      throw e;
    }
  }

  async getContainerStats(id: string): Promise<ContainerStats | null> {
    try {
      return await this.getContainerStatsCached(id);
    } catch (e) {
      if (e instanceof DockerProviderError) throw e;
      if (isStatusCode(e, 404)) throw notFoundError("container", id);
      throw connectionError(e);
    }
  }

  async getContainerLogs(id: string, options: LogOptions = {}): Promise<ContainerLog[]> {
    try {
      const lines = Math.min(Math.max(options.lines ?? 100, 1), 5000);
      const buffer = await this.docker
        .getContainer(sanitizeId(id))
        .logs({ stdout: true, stderr: true, timestamps: true, tail: lines, follow: false });
      const timestamps = options.timestamps !== false;
      let logs = demuxDockerLogs(buffer as Buffer, timestamps);
      if (options.stream === "stdout") logs = logs.filter((l) => l.stream === "stdout");
      if (options.stream === "stderr") logs = logs.filter((l) => l.stream === "stderr");
      if (!timestamps) logs = logs.map((l) => ({ ...l, timestamp: null }));
      return logs;
    } catch (e) {
      if (isStatusCode(e, 404)) throw notFoundError("container", id);
      throw connectionError(e);
    }
  }

  async listImages(): Promise<Image[]> {
    try {
      const rawImages = await this.docker.listImages({ all: false });
      const containers = await this.listContainers();
      const images = rawImages.map((raw) => normalizeImage(raw as unknown as RawImage));
      return enrichImages(images, containers);
    } catch (e) {
      throw connectionError(e);
    }
  }

  async listVolumes(): Promise<Volume[]> {
    try {
      const result = await this.docker.listVolumes();
      const containers = await this.listContainers();
      const volumes = (result.Volumes ?? []).map((raw) =>
        normalizeVolume(raw as unknown as RawVolume)
      );
      return enrichVolumes(volumes, containers);
    } catch (e) {
      throw connectionError(e);
    }
  }

  async listNetworks(): Promise<DockerNetwork[]> {
    try {
      const rawNetworks = await this.docker.listNetworks();
      return rawNetworks.map((raw) => normalizeNetwork(raw as unknown as RawNetwork));
    } catch (e) {
      throw connectionError(e);
    }
  }
}