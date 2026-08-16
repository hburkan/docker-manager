import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

function req(path: string, cookie?: string): NextRequest {
  return new NextRequest(`http://localhost${path}`, {
    headers: cookie ? { cookie } : {},
  });
}

function locationPath(res: Response): string {
  const loc = res.headers.get("location");
  return loc ? new URL(loc).pathname : "";
}

describe("proxy — protected page prefixes", () => {
  it("redirects unauthenticated /servers to /login", () => {
    const res = proxy(req("/servers"));
    expect(res.status).toBe(307);
    expect(locationPath(res)).toBe("/login");
  });

  it("redirects unauthenticated /servers/:serverId/containers to /login", () => {
    const res = proxy(req("/servers/srv_alpha/containers"));
    expect(res.status).toBe(307);
    expect(locationPath(res)).toBe("/login");
  });

  it("redirects unauthenticated deep server pages to /login", () => {
    for (const path of [
      "/servers/srv_alpha",
      "/servers/srv_alpha/containers/abc123/logs",
      "/servers/srv_alpha/images",
      "/servers/srv_alpha/volumes",
      "/servers/srv_alpha/networks",
      "/servers/srv_alpha/compose",
    ]) {
      const res = proxy(req(path));
      expect(res.status, path).toBe(307);
      expect(locationPath(res), path).toBe("/login");
    }
  });

  it("lets authenticated /servers/:serverId/containers through", () => {
    const res = proxy(req("/servers/srv_alpha/containers", "dm_session=session-token"));
    expect(res.status).toBe(200);
  });

  it("does not redirect API routes (proxy passes through, API enforces auth)", () => {
    for (const path of [
      "/api/servers",
      "/api/servers/srv_alpha",
      "/api/servers/srv_alpha/containers",
      "/api/servers/srv_alpha/containers/abc123/logs",
      "/api/servers/srv_alpha/test",
    ]) {
      const res = proxy(req(path));
      expect(res.status, path).toBe(200);
    }
  });

  it("keeps /login publicly accessible", () => {
    const res = proxy(req("/login"));
    expect(res.status).toBe(200);
  });

  it("keeps /api/auth/login publicly accessible", () => {
    const res = proxy(req("/api/auth/login"));
    expect(res.status).toBe(200);
  });

  it("still protects the other application routes", () => {
    for (const path of ["/", "/containers", "/images", "/volumes", "/networks", "/compose", "/settings"]) {
      const res = proxy(req(path));
      expect(res.status, path).toBe(307);
      expect(locationPath(res), path).toBe("/login");
    }
  });
});
