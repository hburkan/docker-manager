"use client";

import { useSyncExternalStore } from "react";

const listeners = new Set<() => void>();
let cachedNow = 0;
let started = false;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    cachedNow = Date.now();
    setInterval(() => {
      cachedNow = Date.now();
      for (const l of listeners) l();
    }, 5000);
  }
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): number {
  return cachedNow;
}

function getServerSnapshot(): number {
  return 0;
}

export function useNow(): number {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}