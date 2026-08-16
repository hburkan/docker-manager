import type { Database } from "better-sqlite3";

export type AuditEvent =
  | "ADMIN_BOOTSTRAPPED"
  | "LOGIN_SUCCESS"
  | "LOGIN_FAILURE"
  | "LOGOUT"
  | "PASSWORD_CHANGED"
  | "SESSION_EXPIRED"
  | "GOOGLE_LOGIN_SUCCESS"
  | "GOOGLE_LOGIN_FAILURE"
  | "GOOGLE_ACCOUNT_LINKED"
  | "GOOGLE_LOGIN_REJECTED"
  | "SERVER_CREATED"
  | "SERVER_UPDATED"
  | "SERVER_ENABLED"
  | "SERVER_DISABLED"
  | "SERVER_DELETED"
  | "SERVER_CONNECTION_TESTED"
  | "SERVER_CONNECTION_FAILED";

export function recordAuditEvent(
  db: Database,
  event: AuditEvent,
  opts: { userId?: string | null; metadata?: Record<string, string> } = {}
): void {
  db.prepare(
    "INSERT INTO audit_logs (event, user_id, created_at, metadata) VALUES (?, ?, ?, ?)"
  ).run(
    event,
    opts.userId ?? null,
    new Date().toISOString(),
    opts.metadata ? JSON.stringify(opts.metadata) : null
  );
}

export function countAuditEvents(db: Database): number {
  const row = db.prepare("SELECT COUNT(*) AS c FROM audit_logs").get() as { c: number };
  return row.c;
}