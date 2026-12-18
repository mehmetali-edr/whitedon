"use client";
// The signed-in wallet (Sign in with Solana) and its roles, shared by every component.
import { useCallback, useEffect, useSyncExternalStore } from "react";
import bs58 from "bs58";
import { useWallet } from "@solana/wallet-adapter-react";
import { NO_ROLES, SIWS_STATEMENT, hasAnyRole, type Roles } from "./siws";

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
  const { publicKey, signMessage, signIn: walletSignIn } = useWallet();
  const wallet = publicKey?.toBase58() ?? null;
  useEffect(() => {
    if (!state.loaded) refreshSession();
  }, []);

  const signIn = useCallback(async () => {
    if (!wallet) throw new Error("Connect a wallet first.");
    const c = await fetch("/api/auth", { method: "POST", body: JSON.stringify({ action: "challenge", address: wallet }) }).then((r) => r.json());
    if (c.error) throw new Error(c.error);
    let message: string, signature: Uint8Array;
    if (walletSignIn) {
      // Wallet-standard Sign In With Solana (Phantom, Solflare…): the wallet builds and shows the message itself.
      const f = c.fields;
      const out = await walletSignIn({ domain: f.domain, address: f.address, statement: SIWS_STATEMENT, uri: f.uri, version: "1", chainId: "devnet", nonce: f.nonce, issuedAt: f.issuedAt, expirationTime: f.expiresAt });
      if (out.account.address !== wallet) throw new Error("The wallet signed in with a different account. Switch accounts and try again.");
      message = new TextDecoder().decode(out.signedMessage);
      signature = out.signature;
    } else if (signMessage) {
      message = c.message;
      signature = await signMessage(new TextEncoder().encode(c.message));
    } else throw new Error("This wallet cannot sign messages. Try Phantom, Solflare or the WhiteDon sandbox wallet.");
    const v = await fetch("/api/auth", { method: "POST", body: JSON.stringify({ action: "verify", message, signature: bs58.encode(signature) }) }).then((r) => r.json());
    if (v.error) throw new Error(v.error);
    set({ address: v.address, roles: v.roles ?? NO_ROLES, loaded: true });
    return v.roles as Roles;
  }, [wallet, signMessage, walletSignIn]);

  const signOut = useCallback(async () => {
    await fetch("/api/auth", { method: "POST", body: JSON.stringify({ action: "logout" }) });
    set({ address: null, roles: NO_ROLES, loaded: true });
  }, []);

  // A session only counts while the same wallet is connected.
  const active = !!s.address && s.address === wallet;
  return { ...s, wallet, active, roles: active ? s.roles : NO_ROLES, anyRole: active && hasAnyRole(s.roles), signIn, signOut, refresh: refreshSession };
}
