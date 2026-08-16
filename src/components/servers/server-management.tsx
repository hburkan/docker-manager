"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, PenLine, Plus, Trash2 } from "lucide-react";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent } from "@/components/ui/card";
import { ServerStatusBadge } from "./server-status-badge";
import { ServerForm } from "./server-form";
import { ConnectionTestResult as ConnectionTestResultView } from "./connection-test-result";
import { fetchApi } from "@/lib/api-client";
import type { ServerView } from "@/lib/servers/types";
import type { ConnectionTestResult } from "@/lib/servers/service";
import { formatDateShort } from "@/lib/format";

const CONNECTION_LABELS: Record<ServerView["connectionType"], string> = {
  LOCAL_SOCKET: "Local socket",
  DOCKER_TLS: "Docker TLS",
  LEGACY_TCP: "Legacy TCP",
};

interface ServerManagementProps {
  servers: ServerView[];
  isAdmin: boolean;
}

export function ServerManagement({ servers, isAdmin }: ServerManagementProps) {
  const router = useRouter();
  const [editing, setEditing] = useState<ServerView | "new" | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, ConnectionTestResult>>({});
  const [error, setError] = useState<string | null>(null);

  async function handleToggleEnabled(server: ServerView) {
    setBusyId(server.id);
    setError(null);
    try {
      await fetchApi<ServerView>(`/api/servers/${server.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !server.enabled }),
      });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not update server.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleTest(server: ServerView) {
    setBusyId(server.id);
    try {
      const result = await fetchApi<ConnectionTestResult>(`/api/servers/${server.id}/test`, {
        method: "POST",
      });
      setTestResults((prev) => ({ ...prev, [server.id]: result }));
    } catch (e) {
      setTestResults((prev) => ({
        ...prev,
        [server.id]: { ok: false, error: e instanceof Error ? e.message : "Connection test failed." },
      }));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(server: ServerView) {
    if (!window.confirm(`Delete server "${server.name}"? This cannot be undone.`)) return;
    setBusyId(server.id);
    setError(null);
    try {
      await fetchApi<{ ok: boolean }>(`/api/servers/${server.id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete server.");
    } finally {
      setBusyId(null);
    }
  }

  if (editing) {
    return (
      <Card>
        <CardContent className="pt-6">
          <ServerForm
            server={editing === "new" ? null : editing}
            onSaved={() => setEditing(null)}
            onCancel={() => setEditing(null)}
          />
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {servers.length} configured {servers.length === 1 ? "server" : "servers"}
        </p>
        {isAdmin && (
          <Button size="sm" onClick={() => setEditing("new")}>
            <Plus className="size-4" />
            Add server
          </Button>
        )}
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}

      {servers.length === 0 ? (
        <Card>
          <CardContent className="py-10 text-center text-sm text-muted-foreground">
            {isAdmin ? "No Docker servers configured yet. Add your first server." : "No Docker servers configured."}
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Connection</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Enabled</TableHead>
                  <TableHead>Last checked</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {servers.map((server) => (
                  <TableRow key={server.id}>
                    <TableCell>
                      <div className="font-medium">{server.name}</div>
                      {server.description && (
                        <div className="text-xs text-muted-foreground">{server.description}</div>
                      )}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline" className="font-normal">
                        {CONNECTION_LABELS[server.connectionType]}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <ServerStatusBadge status={server.status} />
                    </TableCell>
                    <TableCell>
                      {isAdmin ? (
                        <Switch
                          checked={server.enabled}
                          onCheckedChange={() => handleToggleEnabled(server)}
                          disabled={busyId === server.id}
                          aria-label={`Enable ${server.name}`}
                        />
                      ) : (
                        <span className="text-xs text-muted-foreground">{server.enabled ? "On" : "Off"}</span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {server.lastCheckedAt ? formatDateShort(server.lastCheckedAt) : "Never"}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleTest(server)}
                          disabled={busyId === server.id || !isAdmin}
                          title="Test connection"
                        >
                          {busyId === server.id ? <Loader2 className="size-4 animate-spin" /> : "Test"}
                        </Button>
                        {isAdmin && (
                          <>
                            <Button variant="ghost" size="sm" onClick={() => setEditing(server)} title="Edit">
                              <PenLine className="size-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDelete(server)}
                              disabled={busyId === server.id}
                              title="Delete"
                            >
                              <Trash2 className="size-4 text-destructive" />
                            </Button>
                          </>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {Object.entries(testResults).map(([id, result]) => {
        const server = servers.find((s) => s.id === id);
        if (!server) return null;
        return (
          <div key={id} className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">{server.name}</p>
            <ConnectionTestResultView result={result} />
          </div>
        );
      })}
    </div>
  );
}
