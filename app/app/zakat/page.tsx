"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CAMPAIGNS, CATEGORIES } from "@/lib/catalog";
import { usd } from "@/lib/chain";
import { confirmTx } from "@/lib/chain";
import { useChain, refreshChain } from "@/lib/useChain";
import { KIND, buildDonateTx, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { TxLink } from "@/components/Bits";

// Mirrors the on-chain rule in the program: zakat only to these categories.
const ELIGIBLE = [0, 5];
const GOLD_NISAB_G = 85;
const SILVER_NISAB_G = 595;

const FIELDS = [
  { key: "cash", label: "Cash and bank balances" },
  { key: "gold", label: "Gold and silver (market value)" },
  { key: "invest", label: "Investments, shares, crypto" },
  { key: "business", label: "Business stock for sale" },
  { key: "owed", label: "Money owed to you (likely to be repaid)" },
] as const;

export default function Zakat() {
  const { state } = useChain();
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { setVisible } = useWalletModal();

  const [vals, setVals] = useState<Record<string, number>>({ cash: 9000, gold: 1500, invest: 2500, business: 0, owed: 0 });
  const [debts, setDebts] = useState(1000);
  const [basis, setBasis] = useState<"gold" | "silver">("gold");
  const [pricePerGram, setPricePerGram] = useState(85);
  const [hawl, setHawl] = useState(true);
  const [split, setSplit] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  const assets = Object.values(vals).reduce((a, b) => a + (b || 0), 0);
  const net = Math.max(0, assets - (debts || 0));
  const nisab = (basis === "gold" ? GOLD_NISAB_G : SILVER_NISAB_G) * (pricePerGram || 0);
  const due = hawl && net >= nisab && nisab > 0 ? Math.round(net * 0.025 * 100) / 100 : 0;

  const eligible = CAMPAIGNS.filter((m) => ELIGIBLE.includes(m.category));
  const plan = useMemo(() => {
    const custom = eligible.some((m) => split[m.id] !== undefined);
    if (custom) return eligible.map((m) => ({ campaignId: m.id, amount: split[m.id] ?? 0 }));
    const half = Math.floor(due / eligible.length);
    return eligible.map((m, i) => ({ campaignId: m.id, amount: i === 0 ? Math.round(due - half * (eligible.length - 1)) : half }));
  }, [due, split, eligible]);
  const planTotal = plan.reduce((s, a) => s + a.amount, 0);

  async function pay() {
    if (!publicKey) return setVisible(true);
    setBusy(true);
    setResult(null);
    try {
      const tx = await buildDonateTx(connection, publicKey, plan, KIND.zakat);
      const problem = await preflight(connection, tx, publicKey, planTotal);
      if (problem) return setResult({ ok: false, text: problem.reason + (problem.faucet ? " Get test dollars from the wallet card on the home page first." : "") });
      const sig = await sendTransaction(tx, connection);
      await confirmTx(connection, sig);
      setResult({ ok: true, text: `Your zakat of ${usd(planTotal)} is recorded on chain as zakat, kept separate from general gifts.`, sig });
      refreshChain();
    } catch (e) {
      setResult({ ok: false, text: programError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="section-title" style={{ marginTop: 12 }}>
        <div>
          <span className="eyebrow">Zakat</span>
          <h1 style={{ fontSize: 30 }}>Calculate and pay zakat, tracked on chain</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Zakat is recorded with its own label and the WhiteDon program only lets it reach campaigns that serve eligible recipients:
            people in need after disasters, and students in need. Other campaigns reject it on chain.
          </p>
        </div>
      </div>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="card pad grid" style={{ gap: 16 }}>
          <h2 style={{ fontSize: 19 }}>1. Your wealth held for a lunar year</h2>
          {FIELDS.map((f) => (
            <label key={f.key} className="row between" style={{ gap: 16 }}>
              <span>{f.label}</span>
              <input className="input" style={{ maxWidth: 180 }} type="number" min={0} value={vals[f.key]}
                onChange={(e) => setVals({ ...vals, [f.key]: Math.max(0, Number(e.target.value)) })} />
            </label>
          ))}
          <label className="row between" style={{ gap: 16 }}>
            <span>Debts due now</span>
            <input className="input" style={{ maxWidth: 180 }} type="number" min={0} value={debts} onChange={(e) => setDebts(Math.max(0, Number(e.target.value)))} />
          </label>

          <h2 style={{ fontSize: 19, marginTop: 8 }}>2. Nisab threshold</h2>
          <div className="row wrap">
            <div className="filter">
              <button className={basis === "gold" ? "on" : ""} onClick={() => setBasis("gold")}>Gold ({GOLD_NISAB_G} g)</button>
              <button className={basis === "silver" ? "on" : ""} onClick={() => setBasis("silver")}>Silver ({SILVER_NISAB_G} g)</button>
            </div>
            <label className="row" style={{ marginLeft: "auto" }}>
              <span className="note">Today&apos;s {basis} price per gram ($)</span>
              <input className="input" style={{ maxWidth: 120 }} type="number" min={0} step={0.01} value={pricePerGram} onChange={(e) => setPricePerGram(Math.max(0, Number(e.target.value)))} />
            </label>
          </div>
          <label className="row"><input type="checkbox" checked={hawl} onChange={(e) => setHawl(e.target.checked)} /> I have held this wealth above nisab for one full lunar year (hawl)</label>

          <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 12 }}>
            <div className="card pad stat" style={{ boxShadow: "none" }}><b>{usd(net)}</b><span>net zakatable wealth</span></div>
            <div className="card pad stat" style={{ boxShadow: "none" }}><b>{usd(nisab)}</b><span>nisab ({basis})</span></div>
            <div className="card pad stat" style={{ boxShadow: "none", background: "color-mix(in srgb, var(--brand) 10%, var(--surface))" }}><b style={{ color: "var(--brand)" }}>{usd(due, 2)}</b><span>zakat due (2.5%)</span></div>
          </div>
          {!hawl && <div className="note">Zakat is due once the wealth has been held for a lunar year.</div>}
          {hawl && net < nisab && <div className="note">Your net wealth is below nisab, so no zakat is due. You can still give a general gift on any campaign.</div>}
          <div className="verdict wait note">
            This calculator is a simplified guide, not a religious ruling. Rules differ between schools of thought (for example on gold vs silver nisab, jewellery and debts). Please ask a qualified scholar about your situation.
          </div>
        </div>

        <aside className="card pad grid" style={{ gap: 14, position: "sticky", top: 90 }}>
          <h3 style={{ fontSize: 18 }}>3. Pay to eligible campaigns</h3>
          {eligible.map((m) => {
            const c = state?.campaigns.find((x) => x.id === m.id);
            const a = plan.find((p) => p.campaignId === m.id)!;
            return (
              <div key={m.id} className="grid" style={{ gap: 6 }}>
                <div className="row between">
                  <Link href={`/campaign/${m.slug}`} className="x">{m.title}</Link>
                  <span className="chip">{CATEGORIES[m.category].icon}</span>
                </div>
                <div className="row">
                  <span className="note" style={{ flex: 1 }}>{usd(c?.zakatRaised ?? 0)} zakat received so far</span>
                  <label className="amt" style={{ width: 110 }}>$
                    <input type="number" min={0} value={a.amount} onChange={(e) => setSplit({ ...Object.fromEntries(plan.map((p) => [p.campaignId, p.amount])), [m.id]: Math.max(0, Number(e.target.value)) })} />
                  </label>
                </div>
              </div>
            );
          })}
          <button className="btn" disabled={busy || planTotal <= 0} onClick={pay}>
            {busy ? "Waiting for wallet…" : publicKey ? `Pay ${usd(planTotal, 2)} zakat · one approval` : "Connect wallet to pay"}
          </button>
          {result && <div className={`verdict ${result.ok ? "fair" : "hold"}`}>{result.text} {result.sig && <TxLink sig={result.sig} />}</div>}
          <div className="note">Mosque, library, animal and tree campaigns accept general gifts (sadaqah) but not zakat. The program enforces this.</div>
        </aside>
      </div>
    </>
  );
}
