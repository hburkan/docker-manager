"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2, TriangleAlert } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { fetchApi } from "@/lib/api-client";
import type { ServerView } from "@/lib/servers/types";
import type { ConnectionTestResult } from "@/lib/servers/service";
import { ConnectionTestResult as ConnectionTestResultView } from "./connection-test-result";

type ConnectionType = "LOCAL_SOCKET" | "DOCKER_TLS";

interface ServerFormProps {
  server?: ServerView | null;
  onSaved: () => void;
  onCancel: () => void;
}

export function ServerForm({ server, onSaved, onCancel }: ServerFormProps) {
  const router = useRouter();
  const isNew = !server;

  const [name, setName] = useState(server?.name ?? "");
  const [description, setDescription] = useState(server?.description ?? "");
  const [connectionType, setConnectionType] = useState<ConnectionType>(
    server?.connectionType === "DOCKER_TLS" ? "DOCKER_TLS" : "LOCAL_SOCKET"
  );
  const [socketPath, setSocketPath] = useState(
    server?.connectionType === "LOCAL_SOCKET" && server.socketConfigured ? "" : "/var/run/docker.sock"
  );
  const [host, setHost] = useState(server?.host ?? "");
  const [port, setPort] = useState(server?.port?.toString() ?? "2376");
  const [tlsVerify, setTlsVerify] = useState(server?.tlsVerify ?? true);
  const [ca, setCa] = useState("");
  const [cert, setCert] = useState("");
  const [key, setKey] = useState("");
  const [replaceCredentials, setReplaceCredentials] = useState(false);
  const [saveWithoutTest, setSaveWithoutTest] = useState(false);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isTls = connectionType === "DOCKER_TLS";
  const isNewTls = isNew && isTls;
  const needsCredentials = isTls && (isNew || replaceCredentials);
  const credentialsProvided = cert.trim().length > 0 && key.trim().length > 0;

  function handleConnectionTypeChange(next: ConnectionType) {
    setConnectionType(next);
    setTestResult(null);
    if (next === "DOCKER_TLS" && !server) {
      setSocketPath("");
    }
  }

  async function handleTest() {
    setTesting(true);
    setTestResult(null);
    try {
      let result: ConnectionTestResult;

      if (isNew) {
        const credentials =
          needsCredentials && credentialsProvided ? { ca: ca.trim() || undefined, cert: cert.trim(), key: key.trim() } : undefined;

        result = await fetchApi<ConnectionTestResult>("/api/servers/test-config", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            description,
            connectionType,
            socketPath: connectionType === "LOCAL_SOCKET" ? socketPath : undefined,
            host: connectionType === "DOCKER_TLS" ? host : undefined,
            port: connectionType === "DOCKER_TLS" ? Number(port) : undefined,
            tlsVerify,
            credentials,
          }),
        });
      } else {
        result = await fetchApi<ConnectionTestResult>(`/api/servers/${server.id}/test`, {
          method: "POST",
        });
      }

      setTestResult(result);
    } catch (e) {
      setTestResult({
        ok: false,
        error: e instanceof Error ? e.message : "Connection test failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    setTestResult(null);

    const credentials =
      needsCredentials && credentialsProvided ? { ca: ca.trim() || undefined, cert: cert.trim(), key: key.trim() } : undefined;

    try {
      if (isNew) {
        await fetchApi<ServerView>("/api/servers", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            description,
            connectionType,
            socketPath: connectionType === "LOCAL_SOCKET" ? socketPath : undefined,
            host: connectionType === "DOCKER_TLS" ? host : undefined,
            port: connectionType === "DOCKER_TLS" ? Number(port) : undefined,
            tlsVerify,
            credentials,
          }),
        });
      } else {
        await fetchApi<ServerView>(`/api/servers/${server.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            description,
            connectionType,
            socketPath: connectionType === "LOCAL_SOCKET" ? socketPath : undefined,
            host: connectionType === "DOCKER_TLS" ? host : undefined,
            port: connectionType === "DOCKER_TLS" ? Number(port) : undefined,
            tlsVerify,
            credentials,
          }),
        });
      }
      router.refresh();
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save server.");
    } finally {
      setSaving(false);
    }
  }

  const saveDisabled = saving || (isNewTls && !saveWithoutTest);

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="server-name">Name</Label>
          <Input
            id="server-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Production VPS"
            required
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="server-description">Description</Label>
          <Input
            id="server-description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional"
          />
        </div>

        <Tabs value={connectionType} onValueChange={(v) => handleConnectionTypeChange(v as ConnectionType)} className="space-y-3">
          <TabsList>
            <TabsTrigger value="LOCAL_SOCKET">Local socket</TabsTrigger>
            <TabsTrigger value="DOCKER_TLS">Docker TLS</TabsTrigger>
          </TabsList>

          <TabsContent value="LOCAL_SOCKET" className="space-y-1.5">
            <Label htmlFor="server-socket">Socket path</Label>
            <Input
              id="server-socket"
              value={socketPath}
              onChange={(e) => setSocketPath(e.target.value)}
              placeholder="/var/run/docker.sock"
              className="font-mono"
            />
          </TabsContent>

          <TabsContent value="DOCKER_TLS" className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="server-host">Host</Label>
                <Input
                  id="server-host"
                  value={host}
                  onChange={(e) => setHost(e.target.value)}
                  placeholder="192.168.1.10"
                  className="font-mono"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="server-port">Port</Label>
                <Input
                  id="server-port"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  inputMode="numeric"
                  className="font-mono"
                  required
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
              <div className="space-y-0.5">
                <Label htmlFor="server-tls-verify">Verify TLS certificate</Label>
                <p className="text-xs text-muted-foreground">Verifies the daemon certificate against the CA.</p>
              </div>
              <Switch id="server-tls-verify" checked={tlsVerify} onCheckedChange={setTlsVerify} />
            </div>
            {!tlsVerify && (
              <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 p-3 text-sm text-warning">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" />
                <p>Insecure: TLS certificate verification is disabled.</p>
              </div>
            )}

            {!isNew && server?.credentialConfigured && !replaceCredentials ? (
              <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                <div className="space-y-0.5">
                  <p className="text-sm font-medium">Client credentials</p>
                  <p className="text-xs text-muted-foreground">
                    <Badge variant="outline" className="font-normal">Configured</Badge>
                  </p>
                </div>
                <Button type="button" variant="outline" size="sm" onClick={() => setReplaceCredentials(true)}>
                  Replace
                </Button>
              </div>
            ) : (
              <>
                {!isNew && server?.credentialConfigured && (
                  <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <p className="text-sm font-medium">Replace client credentials</p>
                      <p className="text-xs text-muted-foreground">Enter new PEM values to overwrite the stored credentials.</p>
                    </div>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setReplaceCredentials(false)}>
                      Keep existing
                    </Button>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="server-ca">CA certificate (optional)</Label>
                    <Textarea id="server-ca" value={ca} onChange={(e) => setCa(e.target.value)} rows={4} className="font-mono text-xs" placeholder="-----BEGIN CERTIFICATE-----" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="server-cert">Client certificate</Label>
                    <Textarea id="server-cert" value={cert} onChange={(e) => setCert(e.target.value)} rows={4} className="font-mono text-xs" placeholder="-----BEGIN CERTIFICATE-----" required={isNew} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="server-key">Client private key</Label>
                    <Textarea id="server-key" value={key} onChange={(e) => setKey(e.target.value)} rows={4} className="font-mono text-xs" placeholder="-----BEGIN PRIVATE KEY-----" required={isNew} />
                  </div>
                </div>
              </>
            )}
          </TabsContent>
        </Tabs>

        {isNewTls && (
          <label className="flex items-start gap-2 rounded-lg border p-3 text-sm">
            <input
              type="checkbox"
              checked={saveWithoutTest}
              onChange={(e) => setSaveWithoutTest(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Save without testing the connection. The server will be saved and can be tested later from the list.
            </span>
          </label>
        )}

        {error && <p className="text-sm text-destructive">{error}</p>}
        {testResult && <ConnectionTestResultView result={testResult} />}
      </div>

      <div className="flex items-center gap-2">
        <Button type="submit" disabled={saveDisabled}>
          {saving && <Loader2 className="size-4 animate-spin" />}
          {isNew ? "Create server" : "Save changes"}
        </Button>
        <Button type="button" variant="outline" disabled={testing} onClick={handleTest}>
          {testing ? <Loader2 className="size-4 animate-spin" /> : null}
          Test Connection
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
