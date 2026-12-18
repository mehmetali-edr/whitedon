"use client";
// The signed-in wallet (Sign in with Solana) and its roles, shared by every component.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import { NO_ROLES, hasAnyRole, type Roles } from "./siws";

type S = { address: string | null; roles: Roles; loaded: boolean };
let state: S = { address: null, roles: NO_ROLES, loaded: false };
const subs = new Set<() => void>();
const set = (s: S) => {
  state = s;
  subs.forEach((f) => f());
};
let inflight: Promise<void> | null = null;
export function refreshSession() {
  inflight ??= fetch("/api/auth", { cache: "no-store" })
    .then((r) => r.json())
    .then((j) => set({ address: j.address ?? null, roles: j.roles ?? NO_ROLES, loaded: true }))
    .catch(() => set({ ...state, loaded: true }))
    .finally(() => (inflight = null));
  return inflight;
}

export function useSession() {
  const s = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => state,
    () => state
  );
  const { publicKey, signMessage } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  useEffect(() => {
    if (!state.loaded) refreshSession();
  }, []);

  const signIn = useCallback(async () => {
    if (!wallet) throw new Error("Connect a wallet first.");
    if (!signMessage) throw new Error("This wallet cannot sign messages. Try Phantom or the WhiteDon sandbox wallet.");
    const c = await fetch("/api/auth", { method: "POST", body: JSON.stringify({ action: "challenge", address: wallet }) }).then((r) => r.json());
    if (c.error) throw new Error(c.error);
    const sig = await signMessage(new TextEncoder().encode(c.message));
    const v = await fetch("/api/auth", { method: "POST", body: JSON.stringify({ action: "verify", message: c.message, signature: bs58.encode(sig) }) }).then((r) => r.json());
    if (v.error) throw new Error(v.error);
    set({ address: v.address, roles: v.roles ?? NO_ROLES, loaded: true });
    return v.roles as Roles;
  }, [wallet, signMessage]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth", { method: "POST", body: JSON.stringify({ action: "logout" }) });
    set({ address: null, roles: NO_ROLES, loaded: true });
  }, []);

  // A session only counts while the same wallet is connected.
  const active = !!s.address && s.address === wallet;
  return { ...s, wallet, active, roles: active ? s.roles : NO_ROLES, anyRole: active && hasAnyRole(s.roles), signIn, signOut, refresh: refreshSession };
}
