import type { RawContainerInspect, RawImage, RawMount, RawNetwork, RawSystemInfo, RawVolume } from "./normalize";
import type { ContainerState, HealthStatus } from "./types";

export const MOCK_HOSTNAME = "vps-hbo";

function daysAgo(days: number, hour = 12): string {
  const d = new Date(Date.now() - days * 86400000);
  d.setHours(hour, 15, 30, 0);
  return d.toISOString();
}

type RawPortsSettings = Record<
  string,
  { HostIp?: string; HostPort?: string }[]
>;

interface FixtureSeed {
  id: string;
  name: string;
  image: string;
  state: ContainerState;
  health?: HealthStatus;
  status?: string;
  ports?: RawPortsSettings;
  mounts?: RawMount[];
  env?: string[];
  labels?: Record<string, string>;
  networks?: string[];
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number;
  restarts?: number;
  command?: string[];
}

function composeLabels(
  project: string,
  service: string,
  workingDir: string,
  configFile: string
): Record<string, string> {
  return {
    "com.docker.compose.project": project,
    "com.docker.compose.service": service,
    "com.docker.compose.project.working_dir": workingDir,
    "com.docker.compose.project.config_files": configFile,
    "com.docker.compose.version": "2.24.0",
    "com.docker.compose.config-hash": `${project}_${service}_hash`,
  };
}

function aapanelLabels(extra: Record<string, string> = {}): Record<string, string> {
  return { createdBy: "bt_apps", ...extra };
}

function toRawContainer(seed: FixtureSeed): RawContainerInspect {
  const running = seed.state === "running" || seed.state === "paused";
  const state: NonNullable<RawContainerInspect["State"]> = {
    Status: seed.state,
    Running: running,
    Paused: seed.state === "paused",
    Restarting: seed.state === "restarting",
    ExitCode: seed.exitCode ?? 0,
    StartedAt: seed.startedAt ?? seed.createdAt,
    FinishedAt: seed.finishedAt ?? "0001-01-01T00:00:00Z",
  };
  if (seed.health && seed.health !== "none") {
    state.Health = { Status: seed.health };
  }
  const networks: Record<string, { IPAddress?: string }> = {};
  for (const n of seed.networks ?? []) {
    networks[n] = { IPAddress: "" };
  }
  const ports: RawPortsSettings = seed.ports ?? {};
  return {
    Id: seed.id,
    Name: `/${seed.name}`,
    Created: seed.createdAt,
    Image: `sha256:${seed.id}`,
    RestartCount: seed.restarts ?? 0,
    Config: {
      Image: seed.image,
      Cmd: seed.command,
      Env: seed.env,
      Labels: seed.labels ?? {},
    },
    State: state,
    NetworkSettings: { Networks: networks, Ports: ports },
    Mounts: seed.mounts ?? [],
  };
}

const bind = (
  source: string,
  destination: string,
  rw = true
): RawMount => ({ Type: "bind", Source: source, Destination: destination, Mode: rw ? "rw" : "ro", RW: rw });

const volume = (name: string, destination: string, rw = true): RawMount => ({
  Type: "volume",
  Name: name,
  Source: `/var/lib/docker/volumes/${name}/_data`,
  Destination: destination,
  Mode: rw ? "rw" : "ro",
  RW: rw,
});

const SEEDS: FixtureSeed[] = [
  {
    id: "3f2a9c1e8b4d6a7f0c9e1d2b3a4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c",
    name: "vaultwarden",
    image: "vaultwarden/server:1.37.1",
    state: "running",
    health: "healthy",
    status: "Up 3 months (healthy)",
    ports: { "80/tcp": [{ HostIp: "127.0.0.1", HostPort: "8081" }] },
    mounts: [volume("vaultwarden-data", "/data")],
    env: [
      "DOMAIN=https://vault.hbo.dev",
      "SIGNUPS_ALLOWED=false",
      "INVITATIONS_ALLOWED=true",
      "WEBSOCKET_ENABLED=true",
    ],
    labels: { "maintainer": "Vaultwarden" },
    networks: ["bridge"],
    createdAt: daysAgo(90),
    startedAt: daysAgo(90),
    restarts: 0,
    command: ["/start.sh"],
  },
  {
    id: "7d1e3f5a9b2c4d6e8f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e",
    name: "n8n_hbo-n8n_hbo-1",
    image: "n8nio/n8n:latest",
    state: "running",
    status: "Up 3 days",
    ports: { "5678/tcp": [{ HostIp: "127.0.0.1", HostPort: "5678" }] },
    mounts: [bind("/www/dk_project/dk_app/n8n/n8n_hbo/data", "/home/node/.n8n")],
    env: [
      "N8N_VERSION=2.34.6",
      "N8N_PORT=5678",
      "GENERIC_TIMEZONE=Europe/Istanbul",
      "N8N_SECURE_COOKIE=false",
    ],
    labels: composeLabels(
      "n8n_hbo",
      "n8n_hbo",
      "/www/dk_project/dk_app/n8n/n8n_hbo",
      "/www/dk_project/dk_app/n8n/n8n_hbo/docker-compose.yml"
    ),
    networks: ["n8n_hbo_default"],
    createdAt: daysAgo(3),
    startedAt: daysAgo(3),
    restarts: 2,
    command: ["n8n"],
  },
  {
    id: "9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c3d2e1f0a9b8c",
    name: "billionmail",
    image: "billionmail/core:4.9.5",
    state: "running",
    health: "healthy",
    status: "Up 2 weeks (healthy)",
    ports: { "8080/tcp": [{ HostIp: "127.0.0.1", HostPort: "8080" }] },
    mounts: [
      bind("/www/dk_project/dk_app/billionmail/billionmail/data/mail", "/var/mail"),
      bind("/www/dk_project/dk_app/billionmail/billionmail/data/app", "/app/data"),
    ],
    env: ["APP_VERSION=4.9.5", "TZ=Europe/Istanbul"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(14),
    startedAt: daysAgo(14),
    restarts: 0,
  },
  {
    id: "a1b2c3d4e5f60718293a4b5c6d7e8f90123456789abcdef0123456789abcdef",
    name: "billionmail-dovecot-1",
    image: "dovecot/dovecot:2.3.21",
    state: "running",
    health: "healthy",
    status: "Up 2 weeks (healthy)",
    ports: { "993/tcp": [{ HostIp: "127.0.0.1", HostPort: "8993" }] },
    mounts: [bind("/www/dk_project/dk_app/billionmail/billionmail/data/mail", "/var/mail")],
    env: ["DOVECOT_VERSION=2.3.21"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "dovecot",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(14),
    startedAt: daysAgo(14),
    restarts: 0,
  },
  {
    id: "b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3",
    name: "billionmail-postfix-1",
    image: "boky/postfix:3.7.6",
    state: "running",
    status: "Up 2 weeks",
    ports: {
      "25/tcp": [{ HostIp: "0.0.0.0", HostPort: "25" }],
      "465/tcp": [{ HostIp: "127.0.0.1", HostPort: "465" }],
      "587/tcp": [{ HostIp: "127.0.0.1", HostPort: "587" }],
    },
    mounts: [bind("/www/dk_project/dk_app/billionmail/billionmail/data/mail", "/var/mail")],
    env: ["POSTFIX_VERSION=3.7.6"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "postfix",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(14),
    startedAt: daysAgo(14),
    restarts: 0,
  },
  {
    id: "c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4",
    name: "billionmail-pgsql-1",
    image: "postgres:15.3",
    state: "running",
    health: "healthy",
    status: "Up 2 weeks (healthy)",
    ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "5435" }] },
    mounts: [volume("billionmail_pgdata", "/var/lib/postgresql/data")],
    env: ["POSTGRES_VERSION=15.3", "POSTGRES_DB=billionmail"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "pgsql",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(60),
    startedAt: daysAgo(14),
    restarts: 1,
  },
  {
    id: "d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5",
    name: "billionmail-redis-1",
    image: "redis:7.2.4",
    state: "running",
    health: "healthy",
    status: "Up 2 weeks (healthy)",
    ports: { "6379/tcp": [{ HostIp: "127.0.0.1", HostPort: "6379" }] },
    mounts: [volume("billionmail_redisdata", "/data")],
    env: ["REDIS_VERSION=7.2.4"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "redis",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(14),
    startedAt: daysAgo(14),
    restarts: 0,
  },
  {
    id: "e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6",
    name: "billionmail-rspamd-1",
    image: "rspamd/rspamd:3.8.1",
    state: "running",
    health: "healthy",
    status: "Up 2 weeks (healthy)",
    ports: { "11334/tcp": [{ HostIp: "127.0.0.1", HostPort: "11334" }] },
    mounts: [volume("billionmail_rspamddata", "/var/lib/rspamd")],
    env: ["RSPAMD_VERSION=3.8.1"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "rspamd",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(14),
    startedAt: daysAgo(14),
    restarts: 0,
  },
  {
    id: "f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7",
    name: "billionmail-webmail-1",
    image: "billionmail/webmail:4.9.5",
    state: "running",
    status: "Up 2 weeks",
    ports: { "80/tcp": [{ HostIp: "127.0.0.1", HostPort: "8001" }] },
    mounts: [bind("/www/dk_project/dk_app/billionmail/billionmail/data/webmail", "/var/www")],
    env: ["WEBMAIL_VERSION=4.9.5"],
    labels: aapanelLabels(
      composeLabels(
        "billionmail",
        "webmail",
        "/www/dk_project/dk_app/billionmail/billionmail",
        "/www/dk_project/dk_app/billionmail/billionmail/docker-compose.yml"
      )
    ),
    networks: ["billionmail_default"],
    createdAt: daysAgo(14),
    startedAt: daysAgo(14),
    restarts: 0,
  },
  {
    id: "5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7",
    name: "strapi_prod-strapi_prod-1",
    image: "strapi:4.25.0",
    state: "running",
    health: "healthy",
    status: "Up 5 days (healthy)",
    ports: { "1337/tcp": [{ HostIp: "127.0.0.1", HostPort: "1337" }] },
    mounts: [bind("/www/dk_project/dk_app/strapi_prod/data", "/srv/app")],
    env: ["APP_KEYS=test-key", "NODE_ENV=production", "DATABASE_CLIENT=postgres"],
    labels: aapanelLabels(
      composeLabels(
        "strapi_prod",
        "strapi_prod",
        "/www/dk_project/dk_app/strapi_prod",
        "/www/dk_project/dk_app/strapi_prod/docker-compose.yml"
      )
    ),
    networks: ["strapi_prod_default"],
    createdAt: daysAgo(5),
    startedAt: daysAgo(5),
    restarts: 0,
  },
  {
    id: "6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8",
    name: "turkuaz_web_prod-turkuaz_web_prod-1",
    image: "turkuaz/nextjs-web:2.1.0",
    state: "running",
    status: "Up 4 days",
    ports: { "3000/tcp": [{ HostIp: "127.0.0.1", HostPort: "3000" }] },
    mounts: [bind("/www/dk_project/dk_app/turkuaz_web_prod/data", "/app")],
    env: ["NEXT_PUBLIC_APP_ENV=production"],
    labels: composeLabels(
      "turkuaz_web_prod",
      "turkuaz_web_prod",
      "/www/dk_project/dk_app/turkuaz_web_prod",
      "/www/dk_project/dk_app/turkuaz_web_prod/docker-compose.yml"
    ),
    networks: ["turkuaz_web_prod_default"],
    createdAt: daysAgo(4),
    startedAt: daysAgo(4),
    restarts: 0,
  },
  {
    id: "7c8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9",
    name: "turkuaz-signature-api-turkuaz-signature-api-1",
    image: "turkuaz/signature-api:1.4.2",
    state: "running",
    status: "Up 12 days",
    ports: { "4000/tcp": [{ HostIp: "127.0.0.1", HostPort: "4000" }] },
    mounts: [bind("/www/dk_project/dk_app/turkuaz-signature-api/data", "/app/data")],
    env: ["NODE_ENV=production"],
    labels: composeLabels(
      "turkuaz-signature-api",
      "turkuaz-signature-api",
      "/www/dk_project/dk_app/turkuaz-signature-api",
      "/www/dk_project/dk_app/turkuaz-signature-api/docker-compose.yml"
    ),
    networks: ["turkuaz_signature_api_default"],
    createdAt: daysAgo(12),
    startedAt: daysAgo(12),
    restarts: 0,
  },
  {
    id: "8d9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0",
    name: "xyzgroup-xyzgroup-1",
    image: "node:18-alpine",
    state: "exited",
    status: "Exited (0) 2 weeks ago",
    ports: { "3001/tcp": [{ HostIp: "127.0.0.1", HostPort: "3001" }] },
    mounts: [bind("/www/dk_project/dk_app/xyzgroup", "/app")],
    env: ["NODE_ENV=production"],
    labels: composeLabels(
      "xyzgroup",
      "xyzgroup",
      "/www/dk_project/dk_app/xyzgroup",
      "/www/dk_project/dk_app/xyzgroup/docker-compose.yml"
    ),
    networks: ["xyzgroup_default"],
    createdAt: daysAgo(40),
    startedAt: daysAgo(40),
    finishedAt: daysAgo(14, 3),
    exitCode: 0,
    restarts: 0,
    command: ["npm", "run", "start"],
  },
  {
    id: "9e0f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f",
    name: "crm-prod-crm_prod-1",
    image: "registry.hbo.dev/crm:1.8.4",
    state: "running",
    health: "unhealthy",
    status: "Up 6 days (unhealthy)",
    ports: { "80/tcp": [{ HostIp: "127.0.0.1", HostPort: "8085" }] },
    mounts: [bind("/www/dk_project/dk_app/crm_prod/data", "/app/data")],
    env: ["NODE_ENV=production", "TZ=Europe/Istanbul"],
    labels: aapanelLabels(
      composeLabels(
        "crm_prod",
        "crm_prod",
        "/www/dk_project/dk_app/crm_prod",
        "/www/dk_project/dk_app/crm_prod/docker-compose.yml"
      )
    ),
    networks: ["crm_prod_default"],
    createdAt: daysAgo(6),
    startedAt: daysAgo(6),
    restarts: 3,
  },
  {
    id: "0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2",
    name: "uptime-kuma-uptime_kuma-1",
    image: "louislam/uptime-kuma:1.23.13",
    state: "running",
    health: "healthy",
    status: "Up 1 month (healthy)",
    ports: { "3001/tcp": [{ HostIp: "127.0.0.1", HostPort: "3002" }] },
    mounts: [volume("uptime-kuma-data", "/app/data")],
    labels: aapanelLabels(
      composeLabels(
        "uptime_kuma",
        "uptime_kuma",
        "/www/dk_project/dk_app/uptime_kuma",
        "/www/dk_project/dk_app/uptime_kuma/docker-compose.yml"
      )
    ),
    networks: ["uptime_kuma_default"],
    createdAt: daysAgo(30),
    startedAt: daysAgo(30),
    restarts: 0,
  },
  {
    id: "1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3",
    name: "beszel-beszel-agent-1",
    image: "henrygd/beszel-agent:0.8.0",
    state: "running",
    status: "Up 2 months",
    mounts: [
      bind("/var/run/docker.sock", "/var/run/docker.sock", false),
      bind("/etc/beszel-agent", "/beszel-agent"),
    ],
    env: ["PORT=45876"],
    labels: composeLabels(
      "beszel",
      "beszel-agent",
      "/www/dk_project/dk_app/beszel",
      "/www/dk_project/dk_app/beszel/docker-compose.yml"
    ),
    networks: ["beszel_default"],
    createdAt: daysAgo(60),
    startedAt: daysAgo(60),
    restarts: 0,
  },
  {
    id: "2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4",
    name: "beszel-beszel-hub-1",
    image: "henrygd/beszel:0.8.0",
    state: "running",
    health: "healthy",
    status: "Up 2 months (healthy)",
    ports: { "8090/tcp": [{ HostIp: "127.0.0.1", HostPort: "8090" }] },
    mounts: [bind("/www/dk_project/dk_app/beszel/hub/data", "/beszel/data")],
    labels: composeLabels(
      "beszel",
      "beszel-hub",
      "/www/dk_project/dk_app/beszel",
      "/www/dk_project/dk_app/beszel/docker-compose.yml"
    ),
    networks: ["beszel_default"],
    createdAt: daysAgo(60),
    startedAt: daysAgo(60),
    restarts: 0,
  },
  {
    id: "3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5",
    name: "main_postgres-main_postgres-1",
    image: "postgres:16.4",
    state: "running",
    health: "healthy",
    status: "Up 3 weeks (healthy)",
    ports: { "5432/tcp": [{ HostIp: "127.0.0.1", HostPort: "5432" }] },
    mounts: [volume("main_postgres_data", "/var/lib/postgresql/data")],
    env: ["POSTGRES_VERSION=16.4", "POSTGRES_DB=main"],
    labels: composeLabels(
      "main_postgres",
      "main_postgres",
      "/www/dk_project/dk_app/main_postgres",
      "/www/dk_project/dk_app/main_postgres/docker-compose.yml"
    ),
    networks: ["main_postgres_default"],
    createdAt: daysAgo(21),
    startedAt: daysAgo(21),
    restarts: 0,
  },
  {
    id: "4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6",
    name: "turkuaz_web_staging-turkuaz_web_staging-1",
    image: "turkuaz/nextjs-web:2.0.1",
    state: "exited",
    status: "Exited (1) 5 days ago",
    ports: { "3000/tcp": [{ HostIp: "127.0.0.1", HostPort: "3003" }] },
    mounts: [bind("/www/dk_project/dk_app/turkuaz_web_staging/data", "/app")],
    env: ["NEXT_PUBLIC_APP_ENV=staging"],
    labels: composeLabels(
      "turkuaz_web_staging",
      "turkuaz_web_staging",
      "/www/dk_project/dk_app/turkuaz_web_staging",
      "/www/dk_project/dk_app/turkuaz_web_staging/docker-compose.yml"
    ),
    networks: ["turkuaz_web_staging_default"],
    createdAt: daysAgo(5),
    startedAt: daysAgo(5),
    finishedAt: daysAgo(5, 2),
    exitCode: 1,
    restarts: 0,
  },
];

export const MOCK_RAW_CONTAINERS: RawContainerInspect[] = SEEDS.map(toRawContainer);

function seedContainer(id: string, name: string, image: string, extra: Partial<FixtureSeed> = {}): RawContainerInspect {
  return toRawContainer({
    id,
    name,
    image,
    state: "running",
    status: "Up 2 hours",
    ports: { "8080/tcp": [{ HostIp: "0.0.0.0", HostPort: "8080" }] },
    createdAt: daysAgo(3),
    startedAt: new Date(Date.now() - 7200000).toISOString(),
    ...extra,
  });
}

export interface MockSeedDataset {
  hostname: string;
  containers: RawContainerInspect[];
}

export const MOCK_SEED_DATASETS: Record<string, MockSeedDataset> = {
  alpha: {
    hostname: "server-a",
    containers: [
      seedContainer("abc123def456abc123def456abc123def456", "alpha-app", "alpha/app:1.0", { labels: { role: "alpha" } }),
      seedContainer("a1111111111111111111111111111111111", "alpha-db", "postgres:16"),
    ],
  },
  beta: {
    hostname: "server-b",
    containers: [
      seedContainer("abc123def456abc123def456abc123def456", "beta-app", "beta/app:2.0", { labels: { role: "beta" } }),
      seedContainer("b2222222222222222222222222222222222", "beta-worker", "beta/worker:2.0"),
    ],
  },
};

export const MOCK_RAW_IMAGES: RawImage[] = [
  { Id: "sha256:3f2a9c1e8b4d6a7f", RepoTags: ["vaultwarden/server:1.37.1"], RepoDigests: ["vaultwarden/server@sha256:9c0e1d2b3a4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d"], Created: Math.floor(Date.now() / 1000) - 90 * 86400, Size: 45283914 },
  { Id: "sha256:7d1e3f5a9b2c4d6e", RepoTags: ["n8nio/n8n:latest"], RepoDigests: ["n8nio/n8n@sha256:a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0"], Created: Math.floor(Date.now() / 1000) - 3 * 86400, Size: 123456789 },
  { Id: "sha256:9b8c7d6e5f4a3b2c", RepoTags: ["billionmail/core:4.9.5"], RepoDigests: ["billionmail/core@sha256:b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1"], Created: Math.floor(Date.now() / 1000) - 14 * 86400, Size: 87234112 },
  { Id: "sha256:a1b2c3d4e5f60718", RepoTags: ["dovecot/dovecot:2.3.21"], RepoDigests: ["dovecot/dovecot@sha256:c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2"], Created: Math.floor(Date.now() / 1000) - 14 * 86400, Size: 94321011 },
  { Id: "sha256:b2c3d4e5f6a7b8c9", RepoTags: ["boky/postfix:3.7.6"], RepoDigests: ["boky/postfix@sha256:d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3"], Created: Math.floor(Date.now() / 1000) - 14 * 86400, Size: 55123456 },
  { Id: "sha256:c3d4e5f6a7b8c9d0", RepoTags: ["postgres:15.3"], RepoDigests: ["postgres@sha256:e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4"], Created: Math.floor(Date.now() / 1000) - 60 * 86400, Size: 214567890 },
  { Id: "sha256:d4e5f6a7b8c9d0e1", RepoTags: ["redis:7.2.4"], RepoDigests: ["redis@sha256:f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5"], Created: Math.floor(Date.now() / 1000) - 14 * 86400, Size: 41345678 },
  { Id: "sha256:e5f6a7b8c9d0e1f2", RepoTags: ["rspamd/rspamd:3.8.1"], RepoDigests: ["rspamd/rspamd@sha256:a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f"], Created: Math.floor(Date.now() / 1000) - 14 * 86400, Size: 71234567 },
  { Id: "sha256:f6a7b8c9d0e1f2a3", RepoTags: ["billionmail/webmail:4.9.5"], RepoDigests: ["billionmail/webmail@sha256:b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6"], Created: Math.floor(Date.now() / 1000) - 14 * 86400, Size: 91234567 },
  { Id: "sha256:5a6b7c8d9e0f1a2b", RepoTags: ["strapi:4.25.0"], RepoDigests: ["strapi@sha256:c9d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8"], Created: Math.floor(Date.now() / 1000) - 5 * 86400, Size: 134567890 },
  { Id: "sha256:6b7c8d9e0f1a2b3c", RepoTags: ["turkuaz/nextjs-web:2.1.0"], RepoDigests: ["turkuaz/nextjs-web@sha256:d0e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9"], Created: Math.floor(Date.now() / 1000) - 4 * 86400, Size: 181234567 },
  { Id: "sha256:7c8d9e0f1a2b3c4d", RepoTags: ["turkuaz/signature-api:1.4.2"], RepoDigests: ["turkuaz/signature-api@sha256:e1f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0"], Created: Math.floor(Date.now() / 1000) - 12 * 86400, Size: 152345678 },
  { Id: "sha256:8d9e0f1a2b3c4d5e", RepoTags: ["node:18-alpine"], RepoDigests: ["node@sha256:f2a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1"], Created: Math.floor(Date.now() / 1000) - 90 * 86400, Size: 40123456 },
  { Id: "sha256:9e0f1a2b3c4d5e6f", RepoTags: ["registry.hbo.dev/crm:1.8.4"], RepoDigests: ["registry.hbo.dev/crm@sha256:a3b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2"], Created: Math.floor(Date.now() / 1000) - 6 * 86400, Size: 223456789 },
  { Id: "sha256:0a1b2c3d4e5f6a7b", RepoTags: ["louislam/uptime-kuma:1.23.13"], RepoDigests: ["louislam/uptime-kuma@sha256:b4c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a"], Created: Math.floor(Date.now() / 1000) - 30 * 86400, Size: 56789012 },
  { Id: "sha256:1b2c3d4e5f6a7b8c", RepoTags: ["henrygd/beszel-agent:0.8.0"], RepoDigests: ["henrygd/beszel-agent@sha256:c5d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b"], Created: Math.floor(Date.now() / 1000) - 60 * 86400, Size: 20987654 },
  { Id: "sha256:2c3d4e5f6a7b8c9d", RepoTags: ["henrygd/beszel:0.8.0"], RepoDigests: ["henrygd/beszel@sha256:d6e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c"], Created: Math.floor(Date.now() / 1000) - 60 * 86400, Size: 25123456 },
  { Id: "sha256:3d4e5f6a7b8c9d0e", RepoTags: ["postgres:16.4"], RepoDigests: ["postgres@sha256:e7f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"], Created: Math.floor(Date.now() / 1000) - 21 * 86400, Size: 216789012 },
  { Id: "sha256:4e5f6a7b8c9d0e1f", RepoTags: ["turkuaz/nextjs-web:2.0.1"], RepoDigests: ["turkuaz/nextjs-web@sha256:f8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7"], Created: Math.floor(Date.now() / 1000) - 20 * 86400, Size: 179012345 },
  { Id: "sha256:5f6a7b8c9d0e1f2a", RepoTags: ["nginx:1.27.0"], RepoDigests: ["nginx@sha256:a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a"], Created: Math.floor(Date.now() / 1000) - 45 * 86400, Size: 55678901 },
  { Id: "sha256:6a7b8c9d0e1f2a3b", RepoTags: ["alpine:3.20"], RepoDigests: ["alpine@sha256:b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9"], Created: Math.floor(Date.now() / 1000) - 120 * 86400, Size: 4210752 },
  { Id: "sha256:7b8c9d0e1f2a3b4c", RepoTags: ["portainer/portainer-ce:2.20.3"], RepoDigests: ["portainer/portainer-ce@sha256:c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0"], Created: Math.floor(Date.now() / 1000) - 15 * 86400, Size: 121234567 },
  { Id: "sha256:8c9d0e1f2a3b4c5d", RepoTags: ["traefik:v3.1"], RepoDigests: ["traefik@sha256:d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1"], Created: Math.floor(Date.now() / 1000) - 40 * 86400, Size: 93456789 },
  { Id: "sha256:9d0e1f2a3b4c5d6e", RepoTags: ["busybox:1.36"], RepoDigests: ["busybox@sha256:e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6e7f8a9b0c1d2"], Created: Math.floor(Date.now() / 1000) - 150 * 86400, Size: 1572864 },
];

export const MOCK_RAW_VOLUMES: RawVolume[] = [
  { Name: "vaultwarden-data", Driver: "local", Mountpoint: "/var/lib/docker/volumes/vaultwarden-data/_data", Scope: "local", CreatedAt: "2026-05-16T12:00:00Z" },
  { Name: "uptime-kuma-data", Driver: "local", Mountpoint: "/var/lib/docker/volumes/uptime-kuma-data/_data", Scope: "local", CreatedAt: "2026-07-15T09:30:00Z" },
  { Name: "main_postgres_data", Driver: "local", Mountpoint: "/var/lib/docker/volumes/main_postgres_data/_data", Scope: "local", CreatedAt: "2026-07-24T18:45:00Z" },
  { Name: "billionmail_pgdata", Driver: "local", Mountpoint: "/var/lib/docker/volumes/billionmail_pgdata/_data", Scope: "local", CreatedAt: "2026-06-16T08:00:00Z" },
  { Name: "billionmail_redisdata", Driver: "local", Mountpoint: "/var/lib/docker/volumes/billionmail_redisdata/_data", Scope: "local", CreatedAt: "2026-08-01T10:15:00Z" },
  { Name: "billionmail_rspamddata", Driver: "local", Mountpoint: "/var/lib/docker/volumes/billionmail_rspamddata/_data", Scope: "local", CreatedAt: "2026-08-01T10:20:00Z" },
  { Name: "old_nginx_html", Driver: "local", Mountpoint: "/var/lib/docker/volumes/old_nginx_html/_data", Scope: "local", CreatedAt: "2025-11-02T14:00:00Z" },
];

export const MOCK_RAW_NETWORKS: RawNetwork[] = [
  { Id: "aabbccddeeff00112233445566778899", Name: "bridge", Driver: "bridge", Scope: "local", Internal: false, Attachable: false, EnableIPv6: false, Containers: { "3f2a9c1e8b4d6a7f": { Name: "vaultwarden", IPv4Address: "172.17.0.2/16", IPv6Address: "" } } },
  { Id: "bbccddeeff00112233445566778899aa", Name: "host", Driver: "host", Scope: "local", Internal: false, Attachable: false, EnableIPv6: false, Containers: {} },
  { Id: "ccddeeff00112233445566778899aabb", Name: "none", Driver: "null", Scope: "local", Internal: false, Attachable: false, EnableIPv6: false, Containers: {} },
  { Id: "ddeeff00112233445566778899aabbcc", Name: "n8n_hbo_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "7d1e3f5a9b2c4d6e": { Name: "n8n_hbo-n8n_hbo-1", IPv4Address: "172.18.0.2/16", IPv6Address: "" } } },
  { Id: "eeff00112233445566778899aabbccdd", Name: "billionmail_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: {
    "9b8c7d6e5f4a3b2c": { Name: "billionmail", IPv4Address: "172.19.0.2/16", IPv6Address: "" },
    "a1b2c3d4e5f60718": { Name: "billionmail-dovecot-1", IPv4Address: "172.19.0.3/16", IPv6Address: "" },
    "b2c3d4e5f6a7b8c9": { Name: "billionmail-postfix-1", IPv4Address: "172.19.0.4/16", IPv6Address: "" },
    "c3d4e5f6a7b8c9d0": { Name: "billionmail-pgsql-1", IPv4Address: "172.19.0.5/16", IPv6Address: "" },
    "d4e5f6a7b8c9d0e1": { Name: "billionmail-redis-1", IPv4Address: "172.19.0.6/16", IPv6Address: "" },
    "e5f6a7b8c9d0e1f2": { Name: "billionmail-rspamd-1", IPv4Address: "172.19.0.7/16", IPv6Address: "" },
    "f6a7b8c9d0e1f2a3": { Name: "billionmail-webmail-1", IPv4Address: "172.19.0.8/16", IPv6Address: "" },
  } },
  { Id: "ff00112233445566778899aabbccddee", Name: "strapi_prod_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "5a6b7c8d9e0f1a2b": { Name: "strapi_prod-strapi_prod-1", IPv4Address: "172.20.0.2/16", IPv6Address: "" } } },
  { Id: "00112233445566778899aabbccddeeff", Name: "turkuaz_web_prod_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "6b7c8d9e0f1a2b3c": { Name: "turkuaz_web_prod-turkuaz_web_prod-1", IPv4Address: "172.21.0.2/16", IPv6Address: "" } } },
  { Id: "112233445566778899aabbccddeeff00", Name: "turkuaz_web_staging_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "4e5f6a7b8c9d0e1f": { Name: "turkuaz_web_staging-turkuaz_web_staging-1", IPv4Address: "172.22.0.2/16", IPv6Address: "" } } },
  { Id: "2233445566778899aabbccddeeff0011", Name: "turkuaz_signature_api_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "7c8d9e0f1a2b3c4d": { Name: "turkuaz-signature-api-turkuaz-signature-api-1", IPv4Address: "172.23.0.2/16", IPv6Address: "" } } },
  { Id: "33445566778899aabbccddeeff001122", Name: "xyzgroup_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "8d9e0f1a2b3c4d5e": { Name: "xyzgroup-xyzgroup-1", IPv4Address: "172.24.0.2/16", IPv6Address: "" } } },
  { Id: "445566778899aabbccddeeff00112233", Name: "crm_prod_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "9e0f1a2b3c4d5e6f": { Name: "crm-prod-crm_prod-1", IPv4Address: "172.25.0.2/16", IPv6Address: "" } } },
  { Id: "5566778899aabbccddeeff0011223344", Name: "uptime_kuma_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "0a1b2c3d4e5f6a7b": { Name: "uptime-kuma-uptime_kuma-1", IPv4Address: "172.26.0.2/16", IPv6Address: "" } } },
  { Id: "66778899aabbccddeeff001122334455", Name: "beszel_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: {
    "1b2c3d4e5f6a7b8c": { Name: "beszel-beszel-agent-1", IPv4Address: "172.27.0.2/16", IPv6Address: "" },
    "2c3d4e5f6a7b8c9d": { Name: "beszel-beszel-hub-1", IPv4Address: "172.27.0.3/16", IPv6Address: "" },
  } },
  { Id: "778899aabbccddeeff00112233445566", Name: "main_postgres_default", Driver: "bridge", Scope: "local", Internal: false, Attachable: true, EnableIPv6: false, Containers: { "3d4e5f6a7b8c9d0e": { Name: "main_postgres-main_postgres-1", IPv4Address: "172.28.0.2/16", IPv6Address: "" } } },
];

export const MOCK_RAW_SYSTEM_INFO: RawSystemInfo = {
  ServerVersion: "27.5.1",
  ApiVersion: "1.48",
  OSType: "linux",
  OperatingSystem: "Ubuntu 22.04.4 LTS",
  KernelVersion: "6.8.0-50-generic",
  Architecture: "x86_64",
  Name: MOCK_HOSTNAME,
  NCPU: 4,
  MemTotal: 16729718784,
  Driver: "overlay2",
  DockerRootDir: "/var/lib/docker",
  SecurityOptions: ["name=apparmor", "name=seccomp,profile=builtin", "name=cgroups"],
};

export const MOCK_UPTIME_SECONDS = 3086400;

export interface MockStatsSeed {
  cpuPercent: number;
  memoryUsageBytes: number;
  memoryLimitBytes: number;
  networkRxBytes: number;
  networkTxBytes: number;
  blockReadBytes: number;
  blockWriteBytes: number;
  pids: number;
}

export const MOCK_STATS_SEEDS: Record<string, MockStatsSeed> = {
  vaultwarden: { cpuPercent: 0.8, memoryUsageBytes: 230686720, memoryLimitBytes: 536870912, networkRxBytes: 512345678, networkTxBytes: 873456712, blockReadBytes: 128345678, blockWriteBytes: 45345678, pids: 12 },
  "n8n_hbo-n8n_hbo-1": { cpuPercent: 2.1, memoryUsageBytes: 1287654321, memoryLimitBytes: 2147483648, networkRxBytes: 9834567123, networkTxBytes: 12456789123, blockReadBytes: 234567891, blockWriteBytes: 98765432, pids: 34 },
  billionmail: { cpuPercent: 3.5, memoryUsageBytes: 1027604480, memoryLimitBytes: 2147483648, networkRxBytes: 9876543210, networkTxBytes: 11234567890, blockReadBytes: 345678912, blockWriteBytes: 123456789, pids: 28 },
  "billionmail-dovecot-1": { cpuPercent: 0.4, memoryUsageBytes: 199229440, memoryLimitBytes: 536870912, networkRxBytes: 1234567890, networkTxBytes: 2345678910, blockReadBytes: 12345678, blockWriteBytes: 45678912, pids: 9 },
  "billionmail-postfix-1": { cpuPercent: 0.1, memoryUsageBytes: 125829120, memoryLimitBytes: 536870912, networkRxBytes: 2345678910, networkTxBytes: 3456789120, blockReadBytes: 12345678, blockWriteBytes: 23456789, pids: 7 },
  "billionmail-pgsql-1": { cpuPercent: 1.8, memoryUsageBytes: 2254857830, memoryLimitBytes: 4294967296, networkRxBytes: 45678912345, networkTxBytes: 23456789123, blockReadBytes: 156789123456, blockWriteBytes: 98765432123, pids: 18 },
  "billionmail-redis-1": { cpuPercent: 0.7, memoryUsageBytes: 89128960, memoryLimitBytes: 536870912, networkRxBytes: 34567891234, networkTxBytes: 45678912345, blockReadBytes: 234567891, blockWriteBytes: 345678912, pids: 6 },
  "billionmail-rspamd-1": { cpuPercent: 1.2, memoryUsageBytes: 335544320, memoryLimitBytes: 1073741824, networkRxBytes: 5678912345, networkTxBytes: 6789123456, blockReadBytes: 45678912, blockWriteBytes: 23456789, pids: 11 },
  "billionmail-webmail-1": { cpuPercent: 0.6, memoryUsageBytes: 272629760, memoryLimitBytes: 1073741824, networkRxBytes: 6789123456, networkTxBytes: 7891234567, blockReadBytes: 56789123, blockWriteBytes: 34567891, pids: 10 },
  "strapi_prod-strapi_prod-1": { cpuPercent: 1.4, memoryUsageBytes: 786432000, memoryLimitBytes: 2147483648, networkRxBytes: 11234567890, networkTxBytes: 23456789123, blockReadBytes: 123456789, blockWriteBytes: 67891234, pids: 22 },
  "turkuaz_web_prod-turkuaz_web_prod-1": { cpuPercent: 0.9, memoryUsageBytes: 325058560, memoryLimitBytes: 1073741824, networkRxBytes: 23456789123, networkTxBytes: 34567891234, blockReadBytes: 45678912, blockWriteBytes: 23456789, pids: 15 },
  "turkuaz-signature-api-turkuaz-signature-api-1": { cpuPercent: 1.1, memoryUsageBytes: 440401920, memoryLimitBytes: 1073741824, networkRxBytes: 12345678901, networkTxBytes: 23456789012, blockReadBytes: 34567891, blockWriteBytes: 12345678, pids: 13 },
  "crm-prod-crm_prod-1": { cpuPercent: 2.8, memoryUsageBytes: 1572864000, memoryLimitBytes: 2147483648, networkRxBytes: 34567891234, networkTxBytes: 45678912345, blockReadBytes: 234567891, blockWriteBytes: 123456789, pids: 26 },
  "uptime-kuma-uptime_kuma-1": { cpuPercent: 0.3, memoryUsageBytes: 188743680, memoryLimitBytes: 536870912, networkRxBytes: 4567891234, networkTxBytes: 3456789123, blockReadBytes: 34567891, blockWriteBytes: 23456789, pids: 8 },
  "beszel-beszel-agent-1": { cpuPercent: 0.1, memoryUsageBytes: 31457280, memoryLimitBytes: 268435456, networkRxBytes: 891234567, networkTxBytes: 123456789, blockReadBytes: 12345678, blockWriteBytes: 2345678, pids: 3 },
  "beszel-beszel-hub-1": { cpuPercent: 0.2, memoryUsageBytes: 62914560, memoryLimitBytes: 268435456, networkRxBytes: 1234567890, networkTxBytes: 234567891, blockReadBytes: 23456789, blockWriteBytes: 3456789, pids: 5 },
  "main_postgres-main_postgres-1": { cpuPercent: 2.4, memoryUsageBytes: 2936012800, memoryLimitBytes: 4294967296, networkRxBytes: 56789123456, networkTxBytes: 34567891234, blockReadBytes: 234567891234, blockWriteBytes: 156789123456, pids: 21 },
};

export const MOCK_MEMORY_LIMIT_DEFAULT = 1073741824;

export function mockUptime(): number {
  return MOCK_UPTIME_SECONDS;
}

export function logTemplateFor(name: string): string[] {
  const templates: Record<string, string[]> = {
    vaultwarden: [
      "INFO rocket::launch: Starting Rocket server",
      "INFO web: Listening on http://0.0.0.0:80",
      "INFO web: Logging to stdout",
      "INFO vaultwarden::api: Running embedded migration",
      "INFO vaultwarden::mail: Mailer enabled",
      "INFO web: Web vault available at http://0.0.0.0:80",
    ],
    "n8n_hbo-n8n_hbo-1": [
      "N8N-Version: 2.34.6",
      "N8N Running on port 5678",
      "Webhook response service started",
      "Waiting for DB to be ready...",
      "Database connection established",
      "Editor is now accessible via: http://localhost:5678",
      "Telemetry disabled",
    ],
    billionmail: [
      "Starting BillionMail core service v4.9.5",
      "Connecting to message broker",
      "Postfix queue monitor started",
      "API server listening on :8080",
      "Mail routing engine ready",
    ],
    "billionmail-dovecot-1": [
      "Dovecot v2.3.21 starting up (core)",
      "mail_plugin_dir = /usr/lib/dovecot/modules",
      "imap-login: Login: user=<user@hbo.dev>, method=PLAIN, rip=172.19.0.9",
      "imap(user@hbo.dev): Logged out in=12 out=345",
    ],
    "billionmail-postfix-1": [
      "postfix/postfix-script: starting the Postfix mail system",
      "postfix/master[1]: daemon started -- version 3.7.6",
      "postfix/smtpd[42]: connect from mail.hbo.dev[127.0.0.1]",
      "postfix/qmgr[43]: 4A1B2C: from=<user@hbo.dev>, size=1234, nrcpt=1 (queue active)",
    ],
    "billionmail-pgsql-1": [
      "PostgreSQL Database directory appears to contain a database; Skipping initialization",
      "2026-08-15 08:30:12 UTC [1] LOG:  starting PostgreSQL 15.3 (Debian 15.3-1.pgdg120+1) on x86_64",
      "LOG:  listening on IPv4 address \"0.0.0.0\", port 5432",
      "LOG:  database system is ready to accept connections",
      "LOG:  checkpoint starting: time",
    ],
    "billionmail-redis-1": [
      "1:C 15 Aug 2026 08:30:11.000 * oO0OoO0OoO0Oo Redis is starting oO0OoO0OoO0Oo",
      "1:C * Redis version=7.2.4, bits=64, commit=00000000, modified=0",
      "1:M * Running mode=standalone, port=6379.",
      "1:M * Ready to accept connections tcp",
    ],
    "billionmail-rspamd-1": [
      "rspamd 3.8.1 started",
      "rspamd: loading config",
      "lua module 'mime_types' loaded",
      "rspamd: server ready",
    ],
    "billionmail-webmail-1": [
      "Webmail server v4.9.5 listening on :80",
      "Serving static assets from /var/www",
      "Connection to IMAP server established",
    ],
    "strapi_prod-strapi_prod-1": [
      "strapi 4.25.0",
      "admin@strapi::server: Server started at http://0.0.0.0:1337",
      "strapi::middleware: Configuring middleware",
      "strapi::content-api: Content API ready",
    ],
    "turkuaz_web_prod-turkuaz_web_prod-1": [
      "Next.js 15.1.2 (standalone)",
      "Ready in 2.1s",
      "✓ Starting server on port 3000",
      "✓ Static files served from .next/standalone",
    ],
    "turkuaz-signature-api-turkuaz-signature-api-1": [
      "Signature API v1.4.2 starting",
      "Loaded signing certificate",
      "API listening on :4000",
      "E-Signature endpoints registered",
    ],
    "xyzgroup-xyzgroup-1": [
      "> xyzgroup@1.0.0 start",
      "node server.js",
      "Server running on port 3001",
      "Application closed",
    ],
    "crm-prod-crm_prod-1": [
      "CRM server starting v1.8.4",
      "Connected to PostgreSQL database",
      "Health check endpoint /healthz",
      "WARNING: database connection pool exhausted",
      "Server listening on :80",
    ],
    "uptime-kuma-uptime_kuma-1": [
      "Uptime Kuma v1.23.13",
      "Server started on port 3001",
      "SQLite database connected",
      "Monitoring 12 endpoints",
    ],
    "beszel-beszel-agent-1": [
      "beszel-agent v0.8.0 starting",
      "Collecting system metrics",
      "Docker socket connected",
      "Connected to hub at 172.27.0.3:8090",
    ],
    "beszel-beszel-hub-1": [
      "Beszel hub v0.8.0",
      "Server listening on :8090",
      "Database initialized",
      "Agent connected: vps-hbo",
    ],
    "main_postgres-main_postgres-1": [
      "PostgreSQL Database directory appears to contain a database; Skipping initialization",
      "LOG:  starting PostgreSQL 16.4 on x86_64-pc-linux-gnu, compiled by gcc",
      "LOG:  listening on IPv4 address \"0.0.0.0\", port 5432",
      "LOG:  database system is ready to accept connections",
      "LOG:  autovacuum launcher started",
    ],
    "turkuaz_web_staging-turkuaz_web_staging-1": [
      "Next.js 15.1.1 (standalone)",
      "Ready in 1.8s",
      "✓ Starting server on port 3000",
      "EADDRINUSE: address already in use :::3000",
    ],
  };
  return templates[name] ?? [
    "Container started",
    "Service is running",
    "Waiting for requests...",
  ];
}