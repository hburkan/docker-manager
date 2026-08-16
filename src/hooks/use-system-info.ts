"use client";

import { useEffect, useState } from "react";
import { fetchApi } from "@/lib/api-client";
import type { DockerSystemInfo } from "@/lib/docker/types";
import { useRefresh } from "@/components/refresh-provider";

interface SystemInfoState {
  info: DockerSystemInfo | null;
  error: string | null;
  loading: boolean;
}

export function useSystemInfo(serverId?: string | null, pollMs = 30000): SystemInfoState {
  const { version } = useRefresh();
  const [state, setState] = useState<SystemInfoState>({ info: null, error: null, loading: true });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setState((prev) => ({ ...prev, loading: prev.info === null }));
      try {
        const url = serverId ? `/api/servers/${serverId}/system` : "/api/system";
        const info = await fetchApi<DockerSystemInfo>(url);
        if (!cancelled) setState({ info, error: null, loading: false });
      } catch (e) {
        if (!cancelled) {
          setState((prev) => ({
            info: prev.info,
            error: e instanceof Error ? e.message : String(e),
            loading: false,
          }));
        }
      }
    }

    load();
    const id = setInterval(load, pollMs);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [version, pollMs, serverId]);

  return state;
}