"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, TerminalSquare } from "lucide-react";
import { fetchApi } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import { useRefresh } from "@/components/refresh-provider";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { CopyButton } from "./copy-button";
import { EmptyState } from "./empty-state";

type Stream = "all" | "stdout" | "stderr";
type LogLine = { timestamp: string | null; stream: string; message: string };

interface LogViewerProps {
  containerId: string;
  serverId?: string;
  className?: string;
}

const TAIL_DEFAULT = 500;

export function LogViewer({ containerId, serverId, className }: LogViewerProps) {
  const { version } = useRefresh();
  const [stream, setStream] = useState<Stream>("all");
  const [live, setLive] = useState(false);
  const [logs, setLogs] = useState<LogLine[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [autoScroll, setAutoScroll] = useState(true);
  const scrollerRef = useRef<HTMLDivElement>(null);

  const load = useCallback(async (): Promise<LogLine[]> => {
    const base = serverId
      ? `/api/servers/${serverId}/containers/${containerId}`
      : `/api/containers/${containerId}`;
    return await fetchApi<LogLine[]>(
      `${base}/logs?lines=${TAIL_DEFAULT}&stream=${stream}`
    );
  }, [containerId, serverId, stream]);

  useEffect(() => {
    let active = true;
    load()
      .then((res) => {
        if (!active) return;
        setLogs(res);
        setError(null);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : "Failed to load logs.");
      });
    return () => {
      active = false;
    };
  }, [load, version]);

  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => {
      load()
        .then((res) => {
          setLogs(res);
          setError(null);
        })
        .catch((e) => {
          setError(e instanceof Error ? e.message : "Failed to load logs.");
        });
    }, 5000);
    return () => clearInterval(id);
  }, [live, load]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (el && autoScroll) el.scrollTop = el.scrollHeight;
  }, [logs, autoScroll]);

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setAutoScroll(nearBottom);
  };

  const copyText = (logs ?? [])
    .map((l) => (l.timestamp ? `[${l.timestamp}] ${l.message}` : l.message))
    .join("\n");

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={stream} onValueChange={(v) => setStream(v as Stream)}>
          <SelectTrigger size="sm" aria-label="Log stream">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="all">All output</SelectItem>
            <SelectItem value="stdout">stdout</SelectItem>
            <SelectItem value="stderr">stderr</SelectItem>
          </SelectContent>
        </Select>
        <Button
          type="button"
          variant={live ? "default" : "outline"}
          size="sm"
          onClick={() => setLive((v) => !v)}
          className={cn(live && "animate-pulse")}
        >
          Live
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {logs === null && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
          <CopyButton text={copyText} />
        </div>
      </div>

      <p className="text-[11px] text-muted-foreground">
        Log output may contain sensitive data such as tokens or passwords. Treat this view as
        confidential.
      </p>

      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="h-[420px] overflow-y-auto rounded-lg border bg-background/80 p-3 font-mono text-xs leading-relaxed"
      >
        {logs === null ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Loading logs…
          </div>
        ) : error ? (
          <p className="text-error">{error}</p>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={TerminalSquare}
            title="No logs"
            description="This container has not written any output yet."
          />
        ) : (
          logs.map((line, i) => (
            <div
              key={i}
              className={cn("whitespace-pre-wrap break-all", line.stream === "stderr" && "text-error")}
            >
              {line.timestamp && <span className="text-muted-foreground">[{line.timestamp}] </span>}
              {line.message}
            </div>
          ))
        )}
      </div>
    </div>
  );
}