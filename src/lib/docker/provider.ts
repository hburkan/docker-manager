import type {
  ComposeProject,
  Container,
  ContainerLog,
  ContainerStats,
  DockerNetwork,
  DockerSystemInfo,
  Image,
  LogOptions,
  ProviderSource,
  Volume,
} from "./types";

export interface DockerProvider {
  readonly source: ProviderSource;

  getSystemInfo(): Promise<DockerSystemInfo>;
  listContainers(): Promise<Container[]>;
  getContainer(id: string): Promise<Container | null>;
  getContainerStats(id: string): Promise<ContainerStats | null>;
  getContainerLogs(id: string, options?: LogOptions): Promise<ContainerLog[]>;
  listImages(): Promise<Image[]>;
  listVolumes(): Promise<Volume[]>;
  listNetworks(): Promise<DockerNetwork[]>;
  getComposeProjects(): Promise<ComposeProject[]>;
  getStandaloneContainers(): Promise<Container[]>;
}