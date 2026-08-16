import { getAppDb } from "@/lib/db";
import { getAuthConfig } from "@/lib/auth/config";
import { getDefaultServer } from "./repository";

export function resolveLegacyServerId(): string | null {
  const config = getAuthConfig();
  const db = getAppDb(config.databasePath);
  const server = getDefaultServer(db);
  return server?.id ?? null;
}

export function redirectToServer(defaultId: string | null, build: (serverId: string) => string): string | null {
  if (!defaultId) return null;
  return build(defaultId);
}