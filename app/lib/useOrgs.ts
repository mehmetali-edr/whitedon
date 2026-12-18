"use client";
// Verified organizations (one shared poller) and the apply / approve actions.
import { useSyncExternalStore } from "react";
import type { OrgRecord } from "./orgTypes";

export type OrgsView = { orgs: Record<string, OrgRecord>; known: string[] };
let data: OrgsView | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
async function load() {
  try {
    const r = await fetch("/api/orgs", { cache: "no-store" });
    if (r.ok) data = await r.json();
  } catch {}
  subs.forEach((f) => f());
}
function subscribe(f: () => void) {
  subs.add(f);
  if (!timer) {
    load();
    timer = setInterval(load, 15000);
  }
  return () => {
    subs.delete(f);
    if (!subs.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
export const useOrgs = () => useSyncExternalStore(subscribe, () => data, () => null);
export const refreshOrgs = () => load();

export async function orgPost<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/orgs", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  await load();
  return j;
}
