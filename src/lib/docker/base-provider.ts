import { groupComposeProjects, listStandaloneContainers } from "./compose";
import type { DockerProvider } from "./provider";
import type {
  ComposeProject,
  Container,
  ContainerLog,
  ContainerStats,
  DockerNetwork,
  DockerSystemInfo,
  Image,
  LogOptions,
  Volume,
} from "./types";

export abstract class BaseDockerProvider implements DockerProvider {
  abstract readonly source: DockerProvider["source"];
  abstract getSystemInfo(): Promise<DockerSystemInfo>;
  abstract listContainers(): Promise<Container[]>;
  abstract getContainer(id: string): Promise<Container | null>;
  abstract getContainerStats(id: string): Promise<ContainerStats | null>;
  abstract getContainerLogs(id: string, options?: LogOptions): Promise<ContainerLog[]>;
  abstract listImages(): Promise<Image[]>;
  abstract listVolumes(): Promise<Volume[]>;
  abstract listNetworks(): Promise<DockerNetwork[]>;

  async getComposeProjects(): Promise<ComposeProject[]> {
    return groupComposeProjects(await this.listContainers());
  }

  async getStandaloneContainers(): Promise<Container[]> {
    return listStandaloneContainers(await this.listContainers());
  }
}