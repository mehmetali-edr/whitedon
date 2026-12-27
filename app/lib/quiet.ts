"use client";
// "Give quietly" in the browser: the list of quiet gifts (one shared fetch), the text the giver's wallet
// signs, and how a gift is shown to someone who is not its giver.
import { useEffect, useState } from "react";
import bs58 from "bs58";

export const QUIET_NAME = "A quiet giver";
export { quietText } from "./quietText";
import { quietText } from "./quietText";
/** What the giver reads next to the checkbox (keep it honest: it is not anonymity). */
export const QUIET_NOTE = "WhiteDon will not show your wallet or the amount on this site, and no badge or share prompt is offered. Campaign totals still count it. This only hides it on WhiteDon: the gift stays public on Solana, where anyone can look it up.";

let cache: Set<string> | null = null;
let pending: Promise<Set<string>> | null = null;
const subs = new Set<(s: Set<string>) => void>();
async function load() {
  pending ??= fetch("/api/quiet", { cache: "no-store" }).then((r) => r.json()).then((j) => new Set<string>(j.quiet ?? [])).catch(() => new Set<string>());
  cache = await pending;
  pending = null;
  subs.forEach((f) => f(cache!));
  return cache;
}
export function refreshQuiet() { return load(); }
/** Donation accounts whose giver chose to give quietly. */
export function useQuiet(): Set<string> {
  const [s, setS] = useState<Set<string>>(cache ?? new Set());
  useEffect(() => {
    subs.add(setS);
    if (!cache) load();
    return () => { subs.delete(setS); };
  }, []);
  return s;
}
/** True when this gift should be hidden from the viewer (it is quiet and the viewer is not its giver). */
export const hidden = (quiet: Set<string>, d: { pda: string; donor: string }, viewer?: string | null) => quiet.has(d.pda) && d.donor !== viewer;

/** After the gift is on Solana: the giver's wallet signs the request, and the site records it. */
export async function markQuiet(sig: string, address: string, signMessage: (m: Uint8Array) => Promise<Uint8Array>) {
  const signature = bs58.encode(await signMessage(new TextEncoder().encode(quietText(sig))));
  const r = await fetch("/api/quiet", { method: "POST", body: JSON.stringify({ sig, address, signature }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? "Could not record the quiet gift.");
  await load();
  return j.gifts as string[];
}
