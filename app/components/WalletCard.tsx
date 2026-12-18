"use client";
import { useEffect, useState, useCallback } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { tokenBalance } from "@/lib/donate";
import { short, usd } from "@/lib/chain";

export function useTokenBalance(mint?: string) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [bal, setBal] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    if (!publicKey) return setBal(null);
    setBal(await tokenBalance(connection, publicKey, mint));
  }, [connection, publicKey, mint]);
  useEffect(() => {
    refresh();
  }, [refresh]);
  return { bal, refresh };
}

export default function WalletCard() {
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const { bal, refresh } = useTokenBalance();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function faucet() {
    if (!publicKey) return;
    setBusy(true);
    setMsg(null);
    const r = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: publicKey.toBase58() }) });
    const j = await r.json();
    setBusy(false);
    setMsg(r.ok ? "Added 500 tUSD to your wallet." : j.error);
    refresh();
  }

  return (
    <div className="card pad wallet-card grid" style={{ gap: 14 }}>
      <div className="row between">
        <span style={{ fontWeight: 700 }}>Your wallet</span>
        <span className="muted mono">{publicKey ? short(publicKey.toBase58()) : "Not connected"}</span>
      </div>
      <div>
        <div className="muted" style={{ fontSize: 13 }}>Test dollars (tUSD) on devnet</div>
        <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: "-0.02em" }}>{bal === null ? "—" : usd(bal, 2)}</div>
      </div>
      {publicKey ? (
        <button className="btn white" onClick={faucet} disabled={busy}>
          {busy ? "Sending…" : "Get 500 test dollars"}
        </button>
      ) : (
        <button className="btn white" onClick={() => setVisible(true)}>Connect Phantom</button>
      )}
      {msg && <div className="muted" style={{ fontSize: 13 }}>{msg}</div>}
      <div className="muted" style={{ fontSize: 12 }}>
        Phantom must be on devnet: Settings → Developer Settings → Testnet Mode → Solana Devnet.
      </div>
    </div>
  );
}
