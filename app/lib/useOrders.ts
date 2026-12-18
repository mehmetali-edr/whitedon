"use client";
// Purchase orders (one shared poller) and the order actions.
import { useSyncExternalStore } from "react";
import type { OrderStatus, PublicOrder } from "./orderTypes";

export type OrderView = PublicOrder & {
  status: OrderStatus;
  confirmText: string;
  delivery?: { at: number; tx: string | null; sha256: string; takenAt?: number }[];
  invoiceView?: { status: string; amount: number; aiScore: number; aiHeld: boolean; approvals: number };
};
let data: OrderView[] | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
async function load() {
  if (typeof document !== "undefined" && document.hidden && data) return;
  try {
    const r = await fetch("/api/orders", { cache: "no-store" });
    if (r.ok) data = (await r.json()).orders;
  } catch {}
  subs.forEach((f) => f());
}
function subscribe(f: () => void) {
  subs.add(f);
  if (!timer) {
    load();
    timer = setInterval(load, 10000);
  }
  return () => {
    subs.delete(f);
    if (!subs.size && timer) {
      clearInterval(timer);
      timer = null;
    }
  };
}
export const useOrders = () => useSyncExternalStore(subscribe, () => data, () => null);
export const refreshOrders = () => load();

export async function orderPost<T = { order: OrderView }>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/orders", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  await load();
  return j;
}
