"use client";
// One shared poller for /api/inkind (need lists + shipments) and the action helpers.
// The connected wallet's address is set by the components (setInkindAddress) so donor actions
// and the "mine" flag follow the wallet.
import { useSyncExternalStore } from "react";
import type { Need, Shipment } from "./inkindTypes";

export type PublicShipment = Omit<Shipment, "donor"> & { donorTag: string; mine: boolean };
export type InkindView = { needs: Need[]; shipments: PublicShipment[] };
let data: InkindView | null = null;
let address: string | null = null;
const subs = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

async function load() {
  if (typeof document !== "undefined" && document.hidden && data) return;
  try {
    const r = await fetch("/api/inkind?address=" + (address ?? ""), { cache: "no-store" });
    if (r.ok) data = await r.json();
  } catch {}
  subs.forEach((f) => f());
}
export const refreshInkind = () => load();
export function setInkindAddress(a: string | null) {
  if (a === address) return;
  address = a;
  load();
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

export function useInkind() {
  return useSyncExternalStore(subscribe, () => data, () => null);
}

async function post<T>(body: Record<string, unknown>): Promise<T> {
  const r = await fetch("/api/inkind", { method: "POST", body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), j);
  return j;
}

/** Donor actions, tied to the connected wallet's address. */
export async function inkindAction<T = Record<string, unknown>>(body: Record<string, unknown>): Promise<T> {
  if (!address) throw new Error("Connect your wallet first.");
  const j = await post<T>({ address, ...body });
  await load();
  return j;
}

/** Depot actions: the charity key signs the receipt record's hash as a Solana memo. */
export async function depotAction<T = Record<string, unknown>>(action: "receive" | "redirect", body: Record<string, unknown>): Promise<T> {
  const j = await post<T>({ action, ...body });
  await load();
  return j;
}
