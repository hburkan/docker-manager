"use client";

import { useMemo, useState } from "react";

export interface SortState {
  key: string;
  dir: "asc" | "desc";
}

interface UseDataTableOptions<T> {
  rows: T[];
  search?: string;
  getSearchText?: (row: T) => string;
  sortValues?: Record<string, (row: T) => string | number | null>;
  initialSort?: SortState;
}

export function useDataTable<T>({
  rows,
  search = "",
  getSearchText,
  sortValues = {},
  initialSort,
}: UseDataTableOptions<T>) {
  const [sort, setSort] = useState<SortState | null>(initialSort ?? null);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query || !getSearchText) return rows;
    return rows.filter((row) => getSearchText(row).toLowerCase().includes(query));
  }, [rows, search, getSearchText]);

  const sorted = useMemo(() => {
    if (!sort) return filtered;
    const get = sortValues[sort.key];
    if (!get) return filtered;
    const dir = sort.dir === "asc" ? 1 : -1;
    return [...filtered].sort((a, b) => {
      const va = get(a);
      const vb = get(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
  }, [filtered, sort, sortValues]);

  const toggleSort = (key: string) => {
    setSort((prev) => {
      if (prev?.key !== key) return { key, dir: "asc" };
      if (prev.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  };

  return { rows: sorted, sort, toggleSort };
}