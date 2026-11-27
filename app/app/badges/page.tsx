"use client";
import { useState, useSyncExternalStore } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PublicKey, Transaction, Keypair } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { BADGES, CATEGORIES, LEVELS, levelFor, metaById } from "@/lib/catalog";
import { badgePda, campaignPda, getProgram, short, usd } from "@/lib/chain";
import { confirmTx } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { programError } from "@/lib/errors";
import { AddrLink, TxLink } from "@/components/Bits";

const readWallet = () => new URLSearchParams(window.location.search).get("wallet") ?? "";

export default function Badges() {
  const { state } = useChain();
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { setVisible } = useWalletModal();
  const param = useSyncExternalStore(() => () => {}, readWallet, () => "");
  const wallet = param || publicKey?.toBase58() || "";
  const [busy, setBusy] = useState<number | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const mine = (state?.donations ?? []).filter((d) => d.donor === wallet);
  const owned = new Map((state?.badges ?? []).filter((b) => b.owner === wallet).map((b) => [b.category, b]));

  async function claim(category: number) {
    if (!publicKey) return setVisible(true);
    const receipt = mine.find((d) => metaById(d.campaign)?.category === category);
    if (!receipt) return;
    setBusy(category);
    setMsg(null);
    try {
      const ro = { publicKey: Keypair.generate().publicKey, signTransaction: async <T,>(t: T) => t, signAllTransactions: async <T,>(t: T[]) => t };
      const program = getProgram(new AnchorProvider(connection, ro, {}));
      const ix = await program.methods
        .claimBadge(category)
        .accounts({ donor: publicKey, campaign: campaignPda(receipt.campaign), donation: new PublicKey(receipt.pda), badge: badgePda(publicKey, category) })
        .instruction();
      const sig = await sendTransaction(new Transaction().add(ix), connection);
      await confirmTx(connection, sig);
      setMsg({ ok: true, text: `${BADGES[category].name} badge minted to your wallet. It can never be transferred.`, sig });
      refreshChain();
    } catch (e) {
      setMsg({ ok: false, text: programError(e) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="section-title" style={{ marginTop: 12 }}>
        <div>
          <span className="eyebrow">Badges</span>
          <h1 style={{ fontSize: 30 }}>Living badges, earned on chain</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Give to a cause and claim its badge with your own donation receipt as proof. Badges are program accounts bound to your wallet:
            they cannot be bought, sold or transferred. They grow from {LEVELS.map((l) => l.name).join(" to ")} as you keep giving.
          </p>
        </div>
        {wallet ? <span className="chip brand mono">{short(wallet)}</span> : <button className="btn" onClick={() => setVisible(true)}>Connect Phantom</button>}
      </div>

      <div className="cards">
        {CATEGORIES.map((cat, i) => {
          const total = mine.filter((d) => metaById(d.campaign)?.category === i).reduce((s, d) => s + d.amount, 0);
          const badge = owned.get(i);
          const level = levelFor(total);
          const next = LEVELS[LEVELS.indexOf(level) + 1];
          const progress = next ? Math.min(1, total / next.min) : 1;
          const can = total > 0 && !badge;
          return (
            <div key={cat.key} className={`card pad badge ${badge ? "owned" : total > 0 ? "ready" : "locked"}`} style={{ ["--tint" as string]: BADGES[i].tint }}>
              <Medal icon={cat.icon} progress={badge ? progress : 0} lit={!!badge} level={badge ? level.name : ""} />
              <div style={{ textAlign: "center" }}>
                <h3 style={{ fontSize: 18 }}>{BADGES[i].name}</h3>
                <div className="note">{cat.label}</div>
              </div>
              <div className="note" style={{ textAlign: "center" }}>
                {badge ? (
                  <>{level.name} · {usd(total)} given{next ? ` · ${usd(next.min - total)} to ${next.name}` : " · top level"}<br /><AddrLink addr={badge.pda}>badge account</AddrLink></>
                ) : total > 0 ? `You gave ${usd(total)}. Claim your badge.` : "Donate to any campaign in this cause to unlock."}
              </div>
              {can && (
                <button className="btn" disabled={busy !== null || !publicKey || (param !== "" && param !== publicKey.toBase58())} onClick={() => claim(i)}>
                  {busy === i ? "Minting…" : "Claim badge"}
                </button>
              )}
            </div>
          );
        })}
      </div>
      {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`} style={{ marginTop: 20 }}>{msg.text} {msg.sig && <TxLink sig={msg.sig} />}</div>}
    </>
  );
}

function Medal({ icon, progress, lit, level }: { icon: string; progress: number; lit: boolean; level: string }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 120 132" width="120" height="132" style={{ justifySelf: "center" }} aria-hidden>
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--line)" strokeWidth="7" />
      <circle cx="60" cy="60" r={r} fill="none" stroke="var(--tint)" strokeWidth="7" strokeLinecap="round"
        strokeDasharray={`${c * progress} ${c}`} transform="rotate(-90 60 60)" style={{ transition: "stroke-dasharray .8s" }} />
      <circle cx="60" cy="60" r="36" fill={lit ? "var(--tint)" : "var(--surface-2)"} opacity={lit ? 0.18 : 1} />
      <text x="60" y="70" textAnchor="middle" fontSize="30" style={{ filter: lit ? "none" : "grayscale(1)", opacity: lit ? 1 : 0.45 }}>{icon}</text>
      {level && <text x="60" y="128" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--tint)">{level.toUpperCase()}</text>}
    </svg>
  );
}
