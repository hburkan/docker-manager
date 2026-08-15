import { NextResponse } from "next/server";
import { requireAuth } from "./require";
import type { SessionUser } from "./sessions";

export interface AuthSession {
  user: SessionUser;
  sessionId: string;
}

export function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: { code: "UNAUTHORIZED", message: "Authentication required." } },
    { status: 401 }
  );
}

export async function withAuth<T>(
  fn: (session: AuthSession) => Promise<T> | T
): Promise<T | NextResponse> {
  const session = await requireAuth();
  if (!session) return unauthorized();
  return fn(session);
}

export function safeLog(event: string): void {
  console.log(`[auth] ${event}`);
}