import { NextResponse } from "next/server";
import type { Database } from "better-sqlite3";
import type { AuthConfig } from "@/lib/auth/config";
import { apiError, apiOk } from "@/lib/api";
import { DockerProviderError } from "@/lib/docker/errors";
import { ServerError } from "@/lib/servers/errors";
import { resolveServerProvider, sanitizeConnectionMessage } from "@/lib/servers/service";
import { setServerStatus } from "@/lib/servers/repository";
import type { DockerProvider } from "@/lib/docker/provider";

export function apiErrorFromServer(e: unknown): NextResponse {
  if (!(e instanceof ServerError)) throw e;
  return NextResponse.json(
    { error: { code: e.code, message: e.message } },
    { status: e.status }
  );
}

export async function withServerApi<T>(
  db: Database,
  config: AuthConfig,
  serverId: string,
  fn: (provider: DockerProvider) => Promise<T>
): Promise<NextResponse> {
  const now = new Date().toISOString();
  try {
    const { provider } = await resolveServerProvider(db, config, serverId);
    const data = await fn(provider);
    setServerStatus(db, serverId, {
      status: "ONLINE",
      lastCheckedAt: now,
      lastSuccessAt: now,
      lastError: null,
    });
    if (data instanceof NextResponse) return data;
    return apiOk(data, provider.source);
  } catch (e) {
    if (e instanceof ServerError) return apiErrorFromServer(e);
    if (e instanceof DockerProviderError) {
      const message = sanitizeConnectionMessage(e.detail ?? e.message);
      if (e.status >= 500) {
        setServerStatus(db, serverId, {
          status: "ERROR",
          lastCheckedAt: now,
          lastError: message,
        });
      }
      return apiError(e.code, e.message, e.status, message);
    }
    const message = sanitizeConnectionMessage(e);
    setServerStatus(db, serverId, {
      status: "ERROR",
      lastCheckedAt: now,
      lastError: message,
    });
    return apiError("INTERNAL_ERROR", "Unexpected error while reading Docker data.", 500, message);
  }
}