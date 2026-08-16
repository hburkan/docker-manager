export type DockerConnectionConfig =
  | { kind: "local-socket"; socketPath: string }
  | { kind: "docker-tls"; host: string; port: number; ca?: string; cert: string; key: string; verifyTls: boolean }
  | { kind: "legacy-tcp"; host: string; port: number };

export interface DockerEngineOptions {
  socketPath?: string;
  host?: string;
  port?: number;
  protocol?: "http" | "https";
  ca?: string | Buffer;
  cert?: string | Buffer;
  key?: string | Buffer;
  rejectUnauthorized?: boolean;
}