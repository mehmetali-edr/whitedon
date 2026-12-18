"use client";
// Evidence records (hashes of invoice files and delivery photos), shared by every page.
import { useSyncExternalStore } from "react";
import type { Evidence } from "./evidence";

let list: Evidence[] | null = null;
const subs = new Set<() => void>();
let loading: Promise<void> | null = null;

export function refreshEvidence() {
  if (!loading)
    loading = fetch("/api/evidence", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { list = j.evidence ?? []; subs.forEach((f) => f()); })
      .catch(() => {})
      .finally(() => (loading = null));
  return loading;
}

export function useEvidence() {
  return useSyncExternalStore(
    (f) => { subs.add(f); if (!list) refreshEvidence(); return () => subs.delete(f); },
    () => list,
    () => null
  );
}
