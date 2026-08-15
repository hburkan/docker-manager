import { DockerEngineProvider } from "./docker-provider";
import { MockDockerProvider } from "./mock-provider";
import type { DockerProvider } from "./provider";

export function resolveProviderSource(): "mock" | "docker" {
  const value = process.env.DOCKER_PROVIDER?.toLowerCase();
  if (value === "docker") return "docker";
  return "mock";
}

let cachedProvider: DockerProvider | null = null;

export function getDockerProvider(): DockerProvider {
  if (!cachedProvider) {
    cachedProvider =
      resolveProviderSource() === "docker" ? new DockerEngineProvider() : new MockDockerProvider();
  }
  return cachedProvider;
}

export function resetProvider(): void {
  cachedProvider = null;
}