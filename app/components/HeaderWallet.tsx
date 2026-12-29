"use client";
// Top-bar wallet button: connect, or the short address with a menu (copy, balance, test dollars,
// switch, disconnect). It uses the wallet adapter every page uses, so the state stays in step.
import { useSession } from "@/lib/useSession";
import { useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import { USDC_FAUCET, USDC_MINT, explorer } from "@/lib/chain";
import { tokenBalanceOf } from "@/lib/tokenBalance";

function useSwitch() {
  const { disconnect, select } = useWallet();
  const { setVisible } = useWalletModal();
  return async () => {
    try {
      await disconnect();
    } catch {}
    select(null);
    setVisible(true);
  };
}

export default function HeaderWallet() {
  const { publicKey, wallet, disconnect, connecting } = useWallet();
  const { connection } = useConnection();
  const { setVisible } = useWalletModal();
  const switchWallet = useSwitch();
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [bal, setBal] = useState<{ sol: number; usd: number; usdc: number } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const address = publicKey?.toBase58() ?? null;

  useEffect(() => {
    if (!open || !publicKey) return;
    let live = true;
    const load = () =>
      Promise.all([connection.getBalance(publicKey).catch(() => 0), tokenBalanceOf(connection, publicKey), tokenBalanceOf(connection, publicKey, USDC_MINT)]).then(
        ([l, u, c]) => live && setBal({ sol: l / LAMPORTS_PER_SOL, usd: u, usdc: c })
      );
    load();
    const t = setInterval(load, 8000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [open, publicKey, connection, tick]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  if (!address)
    return (
      <button className="btn sm wallet-pill" aria-label="Connect wallet" onClick={() => setVisible(true)} disabled={connecting}>
        {connecting ? "Connecting…" : <span>Connect<span className="wp-more"> wallet</span></span>}
      </button>
    );

  async function faucet() {
    setMsg(null);
    setBusy(true);
    const r = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: address }) });
    const j = await r.json().catch(() => ({}));
    setBusy(false);
    setMsg(r.ok ? "500 test dollars added ✓" : j.error ?? "Faucet failed.");
    setTick((t) => t + 1);
  }

  const short = address.slice(0, 4) + "…" + address.slice(-4);
  return (
    <div className="wallet-menu-wrap" ref={box}>
      <button className="btn sm wallet-pill" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title={address}>
        {wallet?.adapter.icon ? <img src={wallet.adapter.icon} alt="" width={16} height={16} /> : <span className="net-dot ok" aria-hidden />}
        <span className="mono">{short}</span>
      </button>
      {open && (
        <div className="wallet-menu card" role="menu">
          <div className="note" style={{ fontSize: 12 }}>{wallet?.adapter.name ?? "Wallet"} · connected</div>
          <div className="mono note" style={{ wordBreak: "break-all", fontSize: 11 }}>{address}</div>
          <div className="wm-net"><span className="net-dot ok" /> Solana devnet (WhiteDon&apos;s network)</div>
          <div className="row between note" style={{ padding: "0 10px" }}>
            <span>{bal ? `$${bal.usdc.toFixed(2)} USDC` : "…"}</span>
            <span>{bal ? `$${bal.usd.toFixed(2)} tUSD` : ""}</span>
            <span>{bal ? `${bal.sol.toFixed(3)} SOL` : ""}</span>
          </div>
          <button role="menuitem" className="wm-item" onClick={() => navigator.clipboard.writeText(address).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
            {copied ? "Copied ✓" : "Copy address"}
          </button>
          <a role="menuitem" className="wm-item" href={USDC_FAUCET} target="_blank" rel="noreferrer">Get devnet USDC (Circle faucet) ↗</a>
          <button role="menuitem" className="wm-item" onClick={faucet} disabled={busy}>{busy ? "Sending…" : "Get 500 test dollars"}</button>
          <a role="menuitem" className="wm-item" href={explorer("address", address)} target="_blank" rel="noreferrer">View on the explorer ↗</a>
          <a role="menuitem" className="wm-item" href="/impact">My donations</a>
          <SessionItems />
          {msg && <div className="note" style={{ padding: "0 10px" }}>{msg}</div>}
          <div className="wm-warn">If a transaction fails, check that your wallet is set to devnet (Phantom: Settings → Developer settings → Testnet mode).</div>
          <button data-wallet-switch role="menuitem" className="wm-item" onClick={() => { setOpen(false); switchWallet(); }}>Switch wallet</button>
          <button role="menuitem" className="wm-item" onClick={() => { setOpen(false); disconnect().catch(() => {}); }}>Disconnect</button>
        </div>
      )}
    </div>
  );
}

/** One line inside a card: which wallet will sign, with Switch and Disconnect (or a Connect button). */
export function WalletBar({ label = "Connect wallet" }: { label?: string }) {
  const { publicKey, disconnect } = useWallet();
  const { setVisible } = useWalletModal();
  const switchWallet = useSwitch();
  const address = publicKey?.toBase58();
  if (!address) return <button className="btn" onClick={() => setVisible(true)}>{label}</button>;
  return (
    <div className="row wrap note" style={{ gap: 8, alignItems: "center" }}>
      <span className="net-dot ok" aria-hidden />
      <span>Signing with <b className="mono" title={address}>{address.slice(0, 4)}…{address.slice(-4)}</b></span>
      <button className="chip" onClick={switchWallet}>Switch</button>
      <button className="chip" onClick={() => disconnect().catch(() => {})}>Disconnect</button>
    </div>
  );
}

/** Sign in with Solana from the wallet menu, and what the signed-in wallet may do. */
function SessionItems() {
  const s = useSession();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (s.active) {
    const r = s.roles;
    const parts = [r.charity.length && `charity for ${r.charity.length} campaign${r.charity.length > 1 ? "s" : ""}`, r.signer.length && `signer on ${r.signer.length}`, r.desk && "verification desk"].filter(Boolean);
    return (
      <>
        <div className="note" style={{ padding: "0 10px", fontSize: 12 }}>✓ Signed in{parts.length ? ` · ${parts.join(" · ")}` : " · donor"}</div>
        <button role="menuitem" className="wm-item" onClick={() => s.signOut()}>Sign out</button>
      </>
    );
  }
  return (
    <>
      <button
        role="menuitem"
        className="wm-item"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await s.signIn();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Check your wallet…" : "Sign in with Solana (charities, signers)"}
      </button>
      {err && <div className="note" style={{ padding: "0 10px", color: "var(--bad)" }}>{err}</div>}
    </>
  );
}
