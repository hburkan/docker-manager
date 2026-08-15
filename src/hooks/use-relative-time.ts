"use client";

import { relativeTime } from "@/lib/format";
import { useNow } from "./use-now";

export function useRelativeTime(iso: string | null | undefined): string {
  const now = useNow();
  if (now === 0) return "…";
  return relativeTime(iso, now);
}