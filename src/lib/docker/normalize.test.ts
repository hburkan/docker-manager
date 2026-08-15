import { describe, expect, it } from "vitest";
import {
  normalizeState,
  splitImageRef,
  resolveVersion,
  parseHealthFromStatus,
  normalizePortsFromSettings,
  demuxDockerLogs,
  normalizeContainerInspect,
  normalizeContainerSummary,
  type RawContainerInspect,
} from "./normalize";
import { REDACTED } from "./redact";

describe("normalizeState", () => {
  it("maps known states", () => {
    expect(normalizeState("running")).toBe("running");
    expect(normalizeState("exited")).toBe("exited");
    expect(normalizeState("paused")).toBe("paused");
    expect(normalizeState("restarting")).toBe("restarting");
    expect(normalizeState("created")).toBe("created");
    expect(normalizeState("dead")).toBe("dead");
    expect(normalizeState("removing")).toBe("removing");
  });

  it("falls back to unknown for unrecognized states", () => {
    expect(normalizeState("weird-state")).toBe("unknown");
    expect(normalizeState(null)).toBe("unknown");
    expect(normalizeState(undefined)).toBe("unknown");
  });
});

describe("splitImageRef", () => {
  it("splits repository and tag", () => {
    expect(splitImageRef("nginx:1.25")).toEqual({ repository: "nginx", tag: "1.25" });
    expect(splitImageRef("ghcr.io/owner/app:latest")).toEqual({
      repository: "ghcr.io/owner/app",
      tag: "latest",
    });
  });

  it("handles images without a tag", () => {
    expect(splitImageRef("nginx")).toEqual({ repository: "nginx", tag: null });
  });
});

describe("resolveVersion", () => {
  it("prefers version env vars", () => {
    expect(resolveVersion("nginx", { VERSION: "1.9.1" })).toBe("1.9.1");
    expect(resolveVersion("n8n", { N8N_VERSION: "1.7.0" })).toBe("1.7.0");
  });

  it("falls back to a version-like tag", () => {
    expect(resolveVersion("nginx:1.25", {})).toBe("1.25");
  });

  it("returns null when nothing version-like exists", () => {
    expect(resolveVersion("nginx:latest", {})).toBeNull();
    expect(resolveVersion("nginx", {})).toBeNull();
  });
});

describe("parseHealthFromStatus", () => {
  it("detects health from status string", () => {
    expect(parseHealthFromStatus("Up 5 minutes (healthy)")).toBe("healthy");
    expect(parseHealthFromStatus("Up 2 minutes (unhealthy)")).toBe("unhealthy");
    expect(parseHealthFromStatus("Up 1 second (health: starting)")).toBe("starting");
  });

  it("returns none without a health marker", () => {
    expect(parseHealthFromStatus("Up 5 minutes")).toBe("none");
    expect(parseHealthFromStatus("Exited (0) 3 hours ago")).toBe("none");
  });
});

describe("normalizePortsFromSettings", () => {
  it("builds port mappings from settings", () => {
    const settings = {
      "80/tcp": [{ HostIp: "0.0.0.0", HostPort: "8080" }],
      "443/tcp": [{ HostIp: "127.0.0.1", HostPort: "8443" }],
      "3306/tcp": [],
    };
    const ports = normalizePortsFromSettings(settings);
    expect(ports).toEqual([
      { ip: "0.0.0.0", publicPort: 8080, privatePort: 80, type: "tcp" },
      { ip: "127.0.0.1", publicPort: 8443, privatePort: 443, type: "tcp" },
      { ip: "", publicPort: null, privatePort: 3306, type: "tcp" },
    ]);
  });

  it("returns empty array for empty settings", () => {
    expect(normalizePortsFromSettings({})).toEqual([]);
  });
});

describe("demuxDockerLogs", () => {
  function frame(streamType: number, text: string): Buffer {
    const payload = Buffer.from(text);
    const header = Buffer.alloc(8);
    header[0] = streamType;
    header.writeUInt32BE(payload.length, 4);
    return Buffer.concat([header, payload]);
  }

  it("demuxes stdout and stderr frames", () => {
    const buffer = Buffer.concat([frame(1, "hello\n"), frame(2, "oops\n")]);
    const logs = demuxDockerLogs(buffer, false);
    expect(logs).toEqual([
      { timestamp: null, stream: "stdout", message: "hello" },
      { timestamp: null, stream: "stderr", message: "oops" },
    ]);
  });

  it("extracts timestamps when requested", () => {
    const buffer = frame(1, "2026-01-01T00:00:00Z msg\n");
    const logs = demuxDockerLogs(buffer, true);
    expect(logs[0].timestamp).toBe("2026-01-01T00:00:00Z");
    expect(logs[0].message).toBe("msg");
  });

  it("strips trailing newlines", () => {
    const logs = demuxDockerLogs(frame(1, "line\n"), false);
    expect(logs[0].message).toBe("line");
  });
});

describe("normalizeContainerInspect secret redaction", () => {
  function rawWith(overrides: Partial<RawContainerInspect> = {}): RawContainerInspect {
    return {
      Id: "3f2a9c1e8b4d6a7f0c9e1d2b3a4c5d6e",
      Name: "/web",
      Image: "sha256:3f2a9c1e8b4d6a7f",
      Created: "2026-01-01T00:00:00Z",
      Config: {
        Image: "example/web:1.0",
        Cmd: ["node", "server.js"],
        Env: ["DB_PASSWORD=hunter2", "TZ=UTC", "N8N_PORT=5678"],
        Labels: {
          "com.docker.compose.project": "web",
          "com.example.API_KEY": "secret-value",
        },
      },
      State: { Status: "running", Running: true },
      ...overrides,
    };
  }

  it("redacts sensitive env values and preserves the rest", () => {
    const c = normalizeContainerInspect(rawWith());
    expect(c.env).toEqual({
      DB_PASSWORD: REDACTED,
      TZ: "UTC",
      N8N_PORT: "5678",
    });
  });

  it("redacts sensitive label values but keeps compose metadata intact", () => {
    const c = normalizeContainerInspect(rawWith());
    expect(c.labels).toEqual({
      "com.docker.compose.project": "web",
      "com.example.API_KEY": REDACTED,
    });
    expect(c.compose.project).toBe("web");
  });

  it("redacts credential tokens inside the command", () => {
    const c = normalizeContainerInspect(rawWith({ Config: { Cmd: ["run", "--password=hunter2"] } }));
    expect(c.command).toBe(`run --password=${REDACTED}`);
  });

  it("still resolves version from the raw env", () => {
    const c = normalizeContainerInspect(rawWith({ Config: { Env: ["N8N_VERSION=2.34.6"] } }));
    expect(c.version).toBe("2.34.6");
  });
});

describe("normalizeContainerSummary command redaction", () => {
  it("redacts credential tokens in the summary Command field", () => {
    const c = normalizeContainerSummary({
      Id: "3f2a9c1e8b4d6a7f0c9e1d2b3a4c5d6e",
      Names: ["/web"],
      Image: "example/web:1.0",
      ImageID: "sha256:3f2a9c1e8b4d6a7f",
      Command: "node server.js --db-password=hunter2",
      Created: 1750000000,
      Ports: [],
      Labels: {},
      State: "running",
      Status: "Up",
    });
    expect(c.command).toBe(`node server.js --db-password=${REDACTED}`);
  });

  it("leaves non-sensitive summary commands intact", () => {
    const c = normalizeContainerSummary({
      Id: "3f2a9c1e8b4d6a7f0c9e1d2b3a4c5d6e",
      Names: ["/web"],
      Image: "example/web:1.0",
      ImageID: "sha256:3f2a9c1e8b4d6a7f",
      Command: "docker-entrypoint.sh npm start",
      Created: 1750000000,
      Ports: [],
      Labels: {},
      State: "running",
      Status: "Up",
    });
    expect(c.command).toBe("docker-entrypoint.sh npm start");
  });
});