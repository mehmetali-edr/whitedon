"use client";
// One shared poller for /api/state so every component sees the same snapshot.
import { useSyncExternalStore } from "react";
import type { ChainState } from "./chain";
import { registerCampaigns, registerTitles } from "./catalog";

let state: ChainState | null = null;
let error: string | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

async function load() {
  // no network or re-render while the tab is in the background
  if (typeof document !== "undefined" && document.hidden && state) return;
  try {
    const r = await fetch("/api/state", { cache: "no-store" });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "Chain unavailable");
    registerCampaigns(j.extra ?? []);
    registerTitles(j.campaigns ?? []);
    state = j;
    error = null;
  } catch (e) {
    error = (e as Error).message;
  }
  subs.forEach((f) => f());
}

export function refreshChain() {
  return load();
}

function subscribe(f: () => void) {
  subs.add(f);
  if (!timer) {
    load();
    timer = setInterval(load, 8000);
  }
  return () => {
    subs.delete(f);
    if (!subs.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}

export function useChain() {
  const s = useSyncExternalStore(subscribe, () => state, () => null);
  const e = useSyncExternalStore(subscribe, () => error, () => null);
  return { state: s, error: e };
}
