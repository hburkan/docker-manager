import type { DockerServerRow } from "@/lib/servers/types";
import type { DockerConnectionConfig } from "./types";

export function localSocketConfig(server: DockerServerRow): DockerConnectionConfig {
  return { kind: "local-socket", socketPath: server.socket_path || "/var/run/docker.sock" };
}