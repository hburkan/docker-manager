import type { SessionUser } from "@/lib/auth/sessions";
import { serverAdminRequiredError } from "./errors";

export function canManageServers(user: SessionUser | null): boolean {
  return user?.role === "admin";
}

export function requireAdmin(user: SessionUser | null): void {
  if (!canManageServers(user)) throw serverAdminRequiredError();
}