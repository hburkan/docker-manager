import { describe, expect, it } from "vitest";
import { canManageServers, requireAdmin } from "./authorization";
import type { SessionUser } from "@/lib/auth/sessions";

const admin: SessionUser = { id: "a1", email: "a@b.c", role: "admin" };
const viewer: SessionUser = { id: "v1", email: "v@b.c", role: "viewer" };

describe("server authorization", () => {
  it("allows admins to manage servers", () => {
    expect(canManageServers(admin)).toBe(true);
    expect(canManageServers(null)).toBe(false);
    expect(canManageServers(viewer)).toBe(false);
  });

  it("requireAdmin throws for viewers and null", () => {
    expect(() => requireAdmin(viewer)).toThrow(/Administrator role required/);
    expect(() => requireAdmin(null)).toThrow(/Administrator role required/);
    expect(() => requireAdmin(admin)).not.toThrow();
  });
});