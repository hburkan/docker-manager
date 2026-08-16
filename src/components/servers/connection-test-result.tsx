"use client";

import { CheckCircle2, XCircle } from "lucide-react";
import type { ConnectionTestResult } from "@/lib/servers/service";

export function ConnectionTestResult({ result }: { result: ConnectionTestResult }) {
  if (!result.ok) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
        <div className="flex items-center gap-2 font-medium text-destructive">
          <XCircle className="size-4" />
          Connection failed
        </div>
        {result.error && <p className="mt-1 text-destructive/90">{result.error}</p>}
        {result.detail && <p className="mt-0.5 text-xs text-muted-foreground">{result.detail}</p>}
      </div>
    );
  }

  const server = result.server;
  return (
    <div className="rounded-lg border border-success/30 bg-success/5 p-3 text-sm">
      <div className="flex items-center gap-2 font-medium text-success">
        <CheckCircle2 className="size-4" />
        Connection succeeded
      </div>
      {server && (
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
          <dt className="text-muted-foreground">Docker</dt>
          <dd className="font-mono">{server.dockerVersion ?? "—"}</dd>
          <dt className="text-muted-foreground">API</dt>
          <dd className="font-mono">{server.apiVersion ?? "—"}</dd>
          <dt className="text-muted-foreground">OS</dt>
          <dd>{server.os ?? "—"}</dd>
          <dt className="text-muted-foreground">Architecture</dt>
          <dd>{server.architecture ?? "—"}</dd>
        </dl>
      )}
    </div>
  );
}
