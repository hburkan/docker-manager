import type { Database } from "better-sqlite3";
import { createServer, countServers, getDefaultServer } from "./repository";
import type { DockerServerRow } from "./types";

export function ensureDefaultServer(db: Database): DockerServerRow | null {
  if (countServers(db) > 0) return getDefaultServer(db);
  const provider = process.env.DOCKER_PROVIDER?.toLowerCase() ?? "";
  if (provider === "docker") {
    if (process.env.DOCKER_HOST) {
      return createServer(db, {
        name: "Local Docker",
        description: "Automatically configured from DOCKER_HOST.",
        connectionType: "LEGACY_TCP",
        providerKind: "docker",
        host: process.env.DOCKER_HOST,
        port: Number(process.env.DOCKER_PORT ?? 2375),
      });
    }
    return createServer(db, {
      name: "Local Docker",
      description: "Automatically configured from DOCKER_SOCKET_PATH.",
      connectionType: "LOCAL_SOCKET",
      providerKind: "docker",
      socketPath: process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock",
    });
  }
  return createServer(db, {
    name: "Local Docker",
    description: "Automatically configured local mock server.",
    connectionType: "LOCAL_SOCKET",
    providerKind: "mock",
    socketPath: "/var/run/docker.sock",
  });
}