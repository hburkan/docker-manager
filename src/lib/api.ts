import { NextResponse } from "next/server";
import { DockerProviderError } from "./docker/errors";
import { getDockerProvider } from "./docker";
import type { ApiEnvelope, ApiErrorBody, ProviderSource } from "./docker/types";
import { requireAuth } from "@/lib/auth/require";
import { unauthorized } from "@/lib/auth/api";

export function apiOk<T>(data: T, source: ProviderSource, init?: ResponseInit): NextResponse {
  const body: ApiEnvelope<T> = {
    data,
    meta: { timestamp: new Date().toISOString(), source },
  };
  return NextResponse.json(body, init);
}

export function apiError(
  code: string,
  message: string,
  status: number,
  detail?: string
): NextResponse {
  const body: ApiErrorBody = { error: { code, message, ...(detail ? { detail } : {}) } };
  return NextResponse.json(body, { status });
}

export function methodNotAllowed(): NextResponse {
  return apiError(
    "METHOD_NOT_ALLOWED",
    "This endpoint is read-only in V1. Mutations are not allowed.",
    405
  );
}

export function handleProviderError(e: unknown): NextResponse {
  if (e instanceof DockerProviderError) {
    return apiError(e.code, e.message, e.status, sanitizeDetail(e.detail));
  }
  const message = e instanceof Error ? e.message : String(e);
  return apiError("INTERNAL_ERROR", "Unexpected error while reading Docker data.", 500, sanitizeDetail(message));
}

function stringifyDetail(detail: unknown): string | undefined {
  if (detail === undefined || detail === null) return undefined;
  if (typeof detail === "string") return detail;
  try {
    return JSON.stringify(detail);
  } catch {
    return String(detail);
  }
}

function replaceLiteral(text: string, needle: string, replacement: string): string {
  return needle ? text.split(needle).join(replacement) : text;
}

function sanitizeDetail(detail: unknown): string | undefined {
  const str = stringifyDetail(detail);
  if (str === undefined) return undefined;

  const socketPath = process.env.DOCKER_SOCKET_PATH || "/var/run/docker.sock";
  let out = replaceLiteral(str, socketPath, "[docker socket]");
  out = replaceLiteral(out, "/var/run/docker.sock", "[docker socket]");

  const host = process.env.DOCKER_HOST;
  if (host) {
    out = replaceLiteral(out, host, "[docker host]");
    const port = process.env.DOCKER_PORT;
    if (port) out = replaceLiteral(out, `${host}:${port}`, "[docker host]");
  }

  return out.length > 500 ? `${out.slice(0, 500)}…` : out;
}

export async function withProvider<T>(
  fn: (provider: ReturnType<typeof getDockerProvider>) => Promise<T>
): Promise<NextResponse> {
  try {
    const provider = getDockerProvider();
    const data = await fn(provider);
    return apiOk(data, provider.source);
  } catch (e) {
    return handleProviderError(e);
  }
}

export async function withAuthProvider<T>(
  fn: (provider: ReturnType<typeof getDockerProvider>) => Promise<T>
): Promise<NextResponse> {
  const session = await requireAuth();
  if (!session) return unauthorized();
  return withProvider(fn);
}

export { getDockerProvider };