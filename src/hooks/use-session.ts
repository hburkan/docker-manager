"use client";

import { useCallback, useEffect, useState } from "react";

export interface SessionUser {
  id: string;
  email: string;
  role: "admin" | "viewer";
}

interface SessionState {
  user: SessionUser | null;
  loading: boolean;
}

export function useSession() {
  const [state, setState] = useState<SessionState>({ user: null, loading: true });

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const body = (await res.json()) as { data?: { authenticated?: boolean; user?: SessionUser } };
      setState({ user: body.data?.authenticated ? body.data.user ?? null : null, loading: false });
    } catch {
      setState({ user: null, loading: false });
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/session", { cache: "no-store" });
        const body = (await res.json()) as { data?: { authenticated?: boolean; user?: SessionUser } };
        if (active) {
          setState({ user: body.data?.authenticated ? body.data.user ?? null : null, loading: false });
        }
      } catch {
        if (active) setState({ user: null, loading: false });
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  return { user: state.user, loading: state.loading, refresh };
}