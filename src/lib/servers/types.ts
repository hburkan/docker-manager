export type ServerConnectionType = "LOCAL_SOCKET" | "DOCKER_TLS" | "LEGACY_TCP";
export type ServerProviderKind = "docker" | "mock";
export type ServerStatus = "UNKNOWN" | "ONLINE" | "OFFLINE" | "ERROR" | "DISABLED";

export interface DockerServerRow {
  id: string;
  name: string;
  description: string | null;
  connection_type: ServerConnectionType;
  provider_kind: ServerProviderKind;
  socket_path: string | null;
  host: string | null;
  port: number | null;
  tls_verify: number;
  enabled: number;
  status: ServerStatus;
  mock_seed: string | null;
  created_at: string;
  updated_at: string;
  last_checked_at: string | null;
  last_success_at: string | null;
  last_error: string | null;
}

export interface ServerView {
  id: string;
  name: string;
  description: string | null;
  connectionType: ServerConnectionType;
  socketConfigured: boolean;
  host: string | null;
  port: number | null;
  tlsVerify: boolean;
  enabled: boolean;
  status: ServerStatus;
  credentialConfigured: boolean;
  createdAt: string;
  updatedAt: string;
  lastCheckedAt: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
}

export interface DecryptedTlsCredentials {
  ca?: string;
  cert: string;
  key: string;
}

export interface ServerCredentialInput {
  ca?: string;
  cert: string;
  key: string;
}

export interface ServerCreateInput {
  name: string;
  description?: string;
  connectionType: "LOCAL_SOCKET" | "DOCKER_TLS";
  socketPath?: string;
  host?: string;
  port?: number;
  tlsVerify?: boolean;
  enabled?: boolean;
  credentials?: ServerCredentialInput | null;
}

export type ServerUpdateInput = Partial<
  Pick<
    ServerCreateInput,
    | "name"
    | "description"
    | "connectionType"
    | "socketPath"
    | "host"
    | "port"
    | "tlsVerify"
    | "enabled"
  >
> & {
  credentials?: ServerCredentialInput | null | undefined;
};