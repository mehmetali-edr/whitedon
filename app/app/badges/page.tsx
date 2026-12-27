"use client";
import { useState, useSyncExternalStore } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useQuiet } from "@/lib/quiet";
import { PublicKey, Transaction, Keypair } from "@solana/web3.js";
import { AnchorProvider } from "@anchor-lang/core";
import { BADGES, CATEGORIES, LEVELS, levelFor, metaById } from "@/lib/catalog";
import { badgePda, campaignPda, getProgram, short, usd } from "@/lib/chain";
import { confirmTx } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { programError } from "@/lib/errors";
import { AddrLink, TxLink } from "@/components/Bits";
import { BADGE_THEME, BadgeIcon, BadgeWatermark } from "@/components/BadgeIcons";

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

  const quiet = useQuiet();
  // a quiet gift earns no badge (a badge would show it)
  const mine = (state?.donations ?? []).filter((d) => d.donor === wallet && !quiet.has(d.pda));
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
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Living badges, earned on chain</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Give to a cause and claim its badge with your own donation receipt as proof. Badges are program accounts bound to your wallet:
            they cannot be bought, sold or transferred. They grow from {LEVELS.map((l) => l.name).join(" to ")} as you keep giving.
          </p>
        </div>
        {wallet ? <span className="chip brand mono">{short(wallet)}</span> : <button className="btn" onClick={() => setVisible(true)}>Connect Phantom</button>}
      </div>

      <section className="badge-stage">
        <div className="badge-grid">
          {CATEGORIES.map((cat, i) => {
            const total = mine.filter((d) => metaById(d.campaign)?.category === i).reduce((s, d) => s + d.amount, 0);
            const badge = owned.get(i);
            const level = levelFor(total);
            const next = LEVELS[LEVELS.indexOf(level) + 1];
            const progress = next ? Math.min(1, total / next.min) : 1;
            const can = total > 0 && !badge;
            const theme = BADGE_THEME[i];
            return (
              <div key={cat.key} className={`bcard ${badge ? "owned" : total > 0 ? "ready" : "locked"}`} style={{ ["--tint" as string]: theme.tint }}>
                <BadgeWatermark cat={i} />
                <div className="borb">
                  <BadgeIcon cat={i} />
                  {badge && <span className="blevel">{level.name}</span>}
                </div>
                <h3>{BADGES[i].name}</h3>
                <div className="bsub">{theme.sub}</div>
                {badge ? (
                  <>
                    <div className="bprog"><i style={{ width: progress * 100 + "%" }} /></div>
                    <div className="bnote">
                      {usd(total)} given{next ? ` · ${usd(next.min - total)} to ${next.name}` : " · top level"} · <AddrLink addr={badge.pda}>badge account</AddrLink>
                    </div>
                  </>
                ) : can ? (
                  <button className="btn gold bclaim" disabled={busy !== null || !publicKey || (param !== "" && param !== publicKey.toBase58())} onClick={() => claim(i)}>
                    {busy === i ? "Minting…" : "Claim badge →"}
                  </button>
                ) : (
                  <span className="btag">{cat.icon} {theme.tag}</span>
                )}
                {!badge && !can && <div className="bnote">Donate to any {cat.label.toLowerCase()} campaign to unlock.</div>}
                {can && <div className="bnote">You gave {usd(total)}. Claim it with your receipt.</div>}
              </div>
            );
          })}
        </div>
        <svg className="badge-heart" viewBox="0 0 600 260" aria-hidden>
          <path d="M0 230 C 160 200 300 190 430 200 S 560 170 600 120" />
          <path d="M470 205 C 420 160 400 120 430 100 C 455 84 472 100 478 116 C 486 98 506 84 528 98 C 556 118 532 160 470 205 Z" />
        </svg>
      </section>
      {msg && <div className={`verdict ${msg.ok ? "fair" : "hold"}`} style={{ marginTop: 20 }}>{msg.text} {msg.sig && <TxLink sig={msg.sig} />}</div>}
    </>
  );
}

