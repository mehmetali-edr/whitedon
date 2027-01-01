"use client";
import { useEffect, useState, useCallback } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { tokenBalanceOrNull } from "@/lib/tokenBalance";
import { short, usd } from "@/lib/chain";

export function useTokenBalance(mint?: string) {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [bal, setBal] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    if (!publicKey) return setBal(null);
    setBal(await tokenBalanceOrNull(connection, publicKey, mint));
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
    <section className="giving-walletcard" aria-label="Your wallet">
      <div className="gw-top">
        <h2>Your wallet</h2>
        <span className="mono">{publicKey ? short(publicKey.toBase58()) : "Not connected"}</span>
      </div>
      <div className="gw-balance">
        <span>Test dollars (tUSD) on devnet</span>
        <b>{bal === null ? "—" : usd(bal, 2)}</b>
      </div>
      <div className="gw-actions">
        {publicKey ? (
          <button className="giving-primary" onClick={faucet} disabled={busy}>
            {busy ? "Sending…" : "Get 500 test dollars"}
          </button>
        ) : (
          <button className="giving-primary" onClick={() => setVisible(true)}>Connect wallet</button>
        )}
        {msg && <span role="status">{msg}</span>}
      </div>
      <p className="gw-hint">Test money on Solana devnet. In Phantom: Settings → Developer settings → Testnet mode → Solana Devnet.</p>
    </section>
  );
}
