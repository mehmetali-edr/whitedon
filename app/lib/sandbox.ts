"use client";
// The role sandbox: this browser makes one devnet key per role (charity, three signers, supplier,
// donor) and keeps them in localStorage only. They never reach the server; the server sees public
// addresses, funds them with a little devnet SOL and test dollars, and builds unsigned transactions.
// The "WhiteDon Sandbox" wallet below signs with whichever role is picked, so the normal pages
// (signer panel, sign-in) work with sandbox keys exactly as with Phantom.
import { BaseMessageSignerWalletAdapter, WalletName, WalletNotReadyError, WalletReadyState } from "@solana/wallet-adapter-base";
import { Keypair, PublicKey, Transaction, VersionedTransaction, type TransactionVersion } from "@solana/web3.js";
import { ed25519 } from "@noble/curves/ed25519.js";

export const ROLES = ["charity", "signer0", "signer1", "signer2", "supplier", "witness", "donor"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  charity: "Charity",
  signer0: "Signer 1 · Field coordinator",
  signer1: "Signer 2 · Finance auditor",
  signer2: "Signer 3 · Independent signer (test accountant role)",
  supplier: "Supplier",
  witness: "Delivery witness · village headman",
  donor: "Donor",
};
export type Box = {
  keys: Record<Role, number[]>;
  role: Role;
  campaignId?: number;
  invoice?: string;
  /** This run's sample invoice PDF, base64: the exact bytes whose SHA-256 is on chain. */
  invoicePdf?: string;
  steps: { label: string; tx?: string }[];
};

// v2: seven roles and the new rules (independent signer, verified supplier, delivery witness)
const KEY = "whitedon-sandbox-v2";
export const loadBox = (): Box | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null");
  } catch {
    return null;
  }
};
export function saveBox(b: Box | null) {
  if (b) localStorage.setItem(KEY, JSON.stringify(b));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event("whitedon-sandbox"));
}
export const kp = (b: Box, r: Role) => Keypair.fromSecretKey(Uint8Array.from(b.keys[r]));
export const pub = (b: Box, r: Role) => kp(b, r).publicKey;
export function newBox(): Box {
  const keys = Object.fromEntries(ROLES.map((r) => [r, Array.from(Keypair.generate().secretKey)])) as Record<Role, number[]>;
  return { keys, role: "charity", steps: [] };
}

/** Signs any transaction with one sandbox key. */
export function signWith<T extends Transaction | VersionedTransaction>(tx: T, k: Keypair): T {
  if (tx instanceof VersionedTransaction) tx.sign([k]);
  else tx.partialSign(k);
  return tx;
}

export const SandboxWalletName = "WhiteDon Sandbox" as WalletName<"WhiteDon Sandbox">;
const ICON =
  "data:image/svg+xml;base64," +
  btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#e8b26a"/><path d="M9 21l7-11 7 11z" fill="#3b210f"/></svg>`);

/** A wallet that signs with the sandbox role picked on /sandbox (devnet test keys from this browser). */
export class SandboxWalletAdapter extends BaseMessageSignerWalletAdapter<"WhiteDon Sandbox"> {
  name = SandboxWalletName;
  url = "/sandbox";
  icon = ICON;
  readonly supportedTransactionVersions: ReadonlySet<TransactionVersion> = new Set(["legacy", 0] as TransactionVersion[]);
  private _key: Keypair | null = null;
  private _connecting = false;

  constructor() {
    super();
    if (typeof window !== "undefined")
      window.addEventListener("whitedon-sandbox", () => {
        if (!this._key) return;
        const b = loadBox();
        if (!b) return void this.disconnect();
        const next = kp(b, b.role);
        if (!next.publicKey.equals(this._key.publicKey)) {
          this._key = next;
          this.emit("connect", next.publicKey);
        }
      });
  }
  get publicKey(): PublicKey | null {
    return this._key?.publicKey ?? null;
  }
  get connecting() {
    return this._connecting;
  }
  get readyState() {
    return typeof window === "undefined" ? WalletReadyState.Unsupported : WalletReadyState.Loadable;
  }
  async connect() {
    const b = loadBox();
    if (!b) {
      const e = new WalletNotReadyError("Open the role sandbox (/sandbox) first: it makes the test keys.");
      this.emit("error", e);
      if (location.pathname !== "/sandbox") location.href = "/sandbox";
      throw e;
    }
    this._connecting = true;
    this._key = kp(b, b.role);
    this._connecting = false;
    this.emit("connect", this._key.publicKey);
  }
  async disconnect() {
    this._key = null;
    this.emit("disconnect");
  }
  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (!this._key) throw new Error("Sandbox wallet not connected");
    return signWith(tx, this._key);
  }
  async signMessage(message: Uint8Array): Promise<Uint8Array> {
    if (!this._key) throw new Error("Sandbox wallet not connected");
    return ed25519.sign(message, this._key.secretKey.slice(0, 32));
  }
}
