import type { Database } from "better-sqlite3";
import { countUsers, createUser, findFirstAdmin } from "./users";
import { hashPassword } from "./password";
import { recordAuditEvent } from "./audit";
import type { AuthConfig } from "./config";

export class AdminBootstrapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AdminBootstrapError";
  }
}

export interface BootstrapResult {
  created: boolean;
  email: string;
}

export async function ensureAdminUser(
  db: Database,
  config: AuthConfig
): Promise<BootstrapResult> {
  const existing = findFirstAdmin(db);
  if (existing) {
    return { created: false, email: existing.email };
  }

  if (countUsers(db) > 0) {
    const anyUser = findFirstAdmin(db);
    return { created: false, email: anyUser?.email ?? "unknown" };
  }

  const email = config.adminEmail;
  const password = config.adminPassword;

  if (!email || !password) {
    throw new AdminBootstrapError(
      "No admin account exists. Set DOCKER_MANAGER_ADMIN_EMAIL and " +
        "DOCKER_MANAGER_ADMIN_PASSWORD in the environment and restart, or create " +
        "a user directly in the database. A default password is never created."
    );
  }
  if (password.length < 12) {
    throw new AdminBootstrapError(
      "DOCKER_MANAGER_ADMIN_PASSWORD is too short. Use at least 12 characters."
    );
  }

  const passwordHash = await hashPassword(password);
  const user = createUser(db, { email, passwordHash, role: "admin" });
  recordAuditEvent(db, "ADMIN_BOOTSTRAPPED", { userId: user.id });
  return { created: true, email: user.email };
}