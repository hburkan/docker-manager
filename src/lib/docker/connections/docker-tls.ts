import type { DockerServerRow, DecryptedTlsCredentials } from "@/lib/servers/types";
import { serverValidationError } from "@/lib/servers/errors";
import type { DockerConnectionConfig } from "./types";

export function isValidPem(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.includes("-----BEGIN ") &&
    value.includes("-----END ") &&
    value.trim().length > 32
  );
}

export function dockerTlsConfig(server: DockerServerRow, creds: DecryptedTlsCredentials): DockerConnectionConfig {
  if (!server.host) throw serverValidationError("Host is required for DOCKER_TLS.");
  if (!isValidPem(creds.cert)) throw serverValidationError("Client certificate is not a valid PEM.");
  if (!isValidPem(creds.key)) throw serverValidationError("Client private key is not a valid PEM.");
  if (creds.ca !== undefined && !isValidPem(creds.ca)) {
    throw serverValidationError("CA certificate is not a valid PEM.");
  }
  return {
    kind: "docker-tls",
    host: server.host,
    port: server.port ?? 2376,
    ca: creds.ca,
    cert: creds.cert,
    key: creds.key,
    verifyTls: server.tls_verify === 1,
  };
}