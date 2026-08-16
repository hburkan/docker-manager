import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getAppDb } from "@/lib/db";
import { getAuthConfig } from "./config";
import { getSessionUser, type SessionUser } from "./sessions";

export const SESSION_COOKIE = "dm_session";

export interface SessionCookieOptions {
  httpOnly: true;
  secure: boolean;
  sameSite: "strict";
  path: "/";
  maxAge: number;
}

export function sessionCookieOptions(ttlMs: number): SessionCookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: Math.floor(ttlMs / 1000),
  };
}

export async function requireAuth(): Promise<{ user: SessionUser; sessionId: string } | null> {
  const config = getAuthConfig();
  const cookieStore = await cookies();
  const token = cookieStore.get(config.sessionCookieName)?.value ?? null;
  return getSessionUser(getAppDb(config.databasePath), token, { ttlMs: config.sessionTtlMs });
}

export async function requirePageAuth(): Promise<{ user: SessionUser; sessionId: string }> {
  const session = await requireAuth();
  if (!session) redirect("/login");
  return session;
}

export function requireRole(user: SessionUser | null, role: "admin" | "viewer"): boolean {
  return user !== null && user.role === role;
}