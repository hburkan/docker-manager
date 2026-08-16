import { DockerEngineProvider } from "./docker-provider";
import { MockDockerProvider } from "./mock-provider";
import type { DockerProvider } from "./provider";
import type { DockerConnectionConfig, DockerEngineOptions } from "./connections/types";
import { localSocketConfig } from "./connections/local-socket";
import { dockerTlsConfig } from "./connections/docker-tls";
import { credentialsRequiredError } from "@/lib/servers/errors";
import type { DockerServerRow, DecryptedTlsCredentials } from "@/lib/servers/types";

function toDockerodeOptions(config: DockerConnectionConfig): DockerEngineOptions {
  switch (config.kind) {
    case "local-socket":
      return { socketPath: config.socketPath };
    case "docker-tls":
      return {
        host: config.host,
        port: config.port,
        protocol: "https",
        ca: config.ca,
        cert: config.cert,
        key: config.key,
        rejectUnauthorized: config.verifyTls,
      };
    case "legacy-tcp":
      return { host: config.host, port: config.port, protocol: "http" };
  }
}

export class DockerProviderFactory {
  static create(server: DockerServerRow, creds?: DecryptedTlsCredentials): DockerProvider {
    if (server.provider_kind === "mock") {
      return new MockDockerProvider({ seed: server.mock_seed ?? undefined });
    }
    let config: DockerConnectionConfig;
    switch (server.connection_type) {
      case "LOCAL_SOCKET":
        config = localSocketConfig(server);
        break;
      case "DOCKER_TLS":
        if (!creds) throw credentialsRequiredError();
        config = dockerTlsConfig(server, creds);
        break;
      case "LEGACY_TCP":
        config = { kind: "legacy-tcp", host: server.host ?? "127.0.0.1", port: server.port ?? 2375 };
        break;
      default:
        throw credentialsRequiredError(); // unreachable; connection_type has a CHECK constraint
    }
    return new DockerEngineProvider(toDockerodeOptions(config));
  }
}