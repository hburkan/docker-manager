import { afterEach, describe, expect, it } from "vitest";
import { requireRole, sessionCookieOptions } from "./require";

describe("sessionCookieOptions", () => {
  const env = process.env as Record<string, string | undefined>;
  const original = env.NODE_ENV;

  afterEach(() => {
    if (original === undefined) {
      delete env.NODE_ENV;
    } else {
      env.NODE_ENV = original;
    }
  });

  it("sets HttpOnly, SameSite=Strict, Path=/, and Max-Age from TTL", () => {
    const opts = sessionCookieOptions(24 * 60 * 60 * 1000);
    expect(opts.httpOnly).toBe(true);
    expect(opts.sameSite).toBe("strict");
    expect(opts.path).toBe("/");
    expect(opts.maxAge).toBe(24 * 60 * 60);
  });

  it("is not Secure in development", () => {
    env.NODE_ENV = "development";
    expect(sessionCookieOptions(1000).secure).toBe(false);
  });

  it("is Secure in production", () => {
    env.NODE_ENV = "production";
    expect(sessionCookieOptions(1000).secure).toBe(true);
  });
});

describe("requireRole", () => {
  it("admits the required role", () => {
    const admin = { id: "u1", email: "a@example.com", role: "admin" as const };
    expect(requireRole(admin, "admin")).toBe(true);
    expect(requireRole(admin, "viewer")).toBe(false);
  });

  it("admits viewer for viewer-role access", () => {
    const viewer = { id: "u2", email: "v@example.com", role: "viewer" as const };
    expect(requireRole(viewer, "viewer")).toBe(true);
    expect(requireRole(viewer, "admin")).toBe(false);
  });

  it("rejects unauthenticated users", () => {
    expect(requireRole(null, "admin")).toBe(false);
    expect(requireRole(null, "viewer")).toBe(false);
  });
});