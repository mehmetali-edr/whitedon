"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { metaById } from "@/lib/catalog";
import { usd, confirmTx } from "@/lib/chain";
import { buildDonateTx, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { refreshChain } from "@/lib/useChain";
import { T, TITLE_TR, looksTurkish, type Lang } from "@/lib/i18n";
import { setLang, useLang } from "@/lib/lang";
import { TxLink } from "./Bits";

type Allocation = { campaignId: number; amount: number; reason: string };
type Msg =
  | { role: "user"; text: string }
  | { role: "bot"; text: string; plan?: Allocation[]; mode?: string; sig?: string; error?: boolean; faucet?: boolean };

/** Turkish for the few English sentences that come from shared helpers. */
function trReason(s: string, lang: Lang) {
  if (lang === "en") return s;
  if (/cancelled the transaction/.test(s)) return T.tr.cancelled;
  if (/needs a little devnet SOL/.test(s)) return "Cüzdanında ağ ücretleri için biraz devnet SOL gerekiyor.";
  const m = s.match(/You have \$([\d.,]+) in test dollars and this gift needs \$([\d.,]+)/);
  if (m) return `Cüzdanında $${m[1]} test doları var, bu bağış $${m[2]} gerektiriyor.`;
  if (/One top-up per minute/.test(s)) return "Dakikada bir kez yükleme yapılabilir.";
  return s;
}

export default function DonationAssistant() {
  // not over the card payment and tracking pages, where it covered text on phones
  const onPayPage = usePathname()?.startsWith("/pay-card") ?? false;
  const [open, setOpen] = useState(false);
  const lang = useLang();
  const t = T[lang];
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { setVisible } = useWalletModal();

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs, open]);

  const say = (m: Msg) => setMsgs((list) => [...list, m]);

  async function ask(text: string) {
    if (!text.trim() || busy) return;
    const l: Lang = lang;
    setLang(l);
    setInput("");
    say({ role: "user", text });
    setBusy(true);
    try {
      const r = await fetch("/api/assistant", { method: "POST", body: JSON.stringify({ text, lang: l }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      say({ role: "bot", text: j.reply, plan: j.allocations?.length ? j.allocations : undefined, mode: j.mode });
    } catch (e) {
      say({ role: "bot", text: (e as Error).message || "Something went wrong.", error: true });
    } finally {
      setBusy(false);
    }
  }

  function edit(i: number, campaignId: number, amount: number) {
    setMsgs((m) =>
      m.map((x, k) => (k === i && x.role === "bot" && x.plan ? { ...x, plan: x.plan.map((a) => (a.campaignId === campaignId ? { ...a, amount } : a)) } : x))
    );
  }

  async function confirm(plan: Allocation[]) {
    if (!publicKey) return setVisible(true);
    setBusy(true);
    try {
      const total = plan.reduce((s, a) => s + a.amount, 0);
      const tx = await buildDonateTx(connection, publicKey, plan);
      const problem = await preflight(connection, tx, publicKey, total);
      if (problem) return say({ role: "bot", text: trReason(problem.reason, lang), error: true, faucet: problem.faucet });
      const sig = await sendTransaction(tx, connection);
      await confirmTx(connection, sig);
      say({ role: "bot", text: t.done(usd(total), plan.filter((a) => a.amount > 0).length), sig });
      refreshChain();
    } catch (e) {
      say({ role: "bot", text: trReason(programError(e), lang), error: true });
    } finally {
      setBusy(false);
    }
  }

  async function topUp() {
    if (!publicKey) return setVisible(true);
    setBusy(true);
    try {
      const r = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: publicKey.toBase58() }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      say({ role: "bot", text: t.faucetDone, sig: j.sig });
    } catch (e) {
      say({ role: "bot", text: trReason((e as Error).message, lang), error: true });
    } finally {
      setBusy(false);
    }
  }

  const title = (id: number) => (lang === "tr" && TITLE_TR[id]) || metaById(id)?.title || `#${id}`;

  if (onPayPage) return null;
  return (
    <>
      <button className={`assist-fab ${open ? "is-open" : ""}`} onClick={() => setOpen(!open)} aria-label={t.title}>
        {open ? "×" : <><span className="pulse" style={{ background: "#fff" }} /> <svg className="giving-chat" viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M20.8 11.6a8.8 8.8 0 0 1-9 8.6c-1.4 0-2.6-.2-3.8-.7L3 21l1.4-4.6A8.4 8.4 0 0 1 3 11.6a8.9 8.9 0 0 1 17.8 0Z"/><path d="M8 10h8m-8 4h5"/></svg><span className="fab-label">{t.fab}</span></>}
      </button>
      {open && (
        // translate="no": this panel translates itself, so the browser must not rewrite it too.
        <div className="assist card" role="dialog" aria-label={t.title} translate="no">
          <div className="assist-head">
            <div className="row between">
              <b>{t.title}</b>
              <div className="row" style={{ gap: 8 }}>
                <button className="assist-close" onClick={() => setOpen(false)} aria-label="Close">×</button>
              </div>
            </div>
            <span className="note">{t.sub}</span>
          </div>
          <div className="assist-body">
            <div className="bubble bot">{t.hello}</div>
            {msgs.map((m, i) => (
              <div key={i} className={`bubble ${m.role} ${m.role === "bot" && m.error ? "err" : ""}`}>
                <div>{m.text} {m.role === "bot" && m.sig && <TxLink sig={m.sig} />}</div>
                {m.role === "bot" && m.faucet && (
                  <button className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={topUp}>{t.faucetBtn}</button>
                )}
                {m.role === "bot" && !!m.plan?.length && (
                  <div className="plan">
                    {m.plan.map((a) => {
                      const meta = metaById(a.campaignId);
                      return (
                        <div className="plan-row" key={a.campaignId}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={meta?.photo} alt="" />
                          <div style={{ minWidth: 0 }}>
                            <b>{title(a.campaignId)}</b>
                            <div className="note">{a.reason}</div>
                          </div>
                          <label className="amt">$
                            <input type="number" min={0} step={0.01} value={a.amount} onChange={(e) => edit(i, a.campaignId, Math.max(0, Math.round(Number(e.target.value) * 100) / 100))} aria-label={title(a.campaignId)} />
                          </label>
                        </div>
                      );
                    })}
                    {/* what will be signed, in full, before the wallet opens */}
                    <div className="note" style={{ border: "1px solid var(--line)", borderRadius: 10, padding: "8px 10px" }}>
                      <b>{lang === "tr" ? "İmzalamadan önce kontrol et" : "Check before you sign"}</b>
                      <div>{lang === "tr" ? "Para birimi: test ABD doları (tUSD, Solana devnet)" : "Currency: test US dollars (tUSD, Solana devnet)"}</div>
                      {m.plan.filter((a) => a.amount > 0).map((a) => <div key={a.campaignId}>{title(a.campaignId)}: {usd(a.amount, 2)}</div>)}
                      <div><b>{lang === "tr" ? "Toplam" : "Total"}: {usd(Math.round(m.plan.reduce((s, a) => s + a.amount * 100, 0)) / 100, 2)}</b></div>
                    </div>
                    <button className="btn" disabled={busy} onClick={() => confirm(m.plan!)}>
                      {publicKey ? t.donate(usd(Math.round(m.plan.reduce((s, a) => s + a.amount * 100, 0)) / 100, 2)) : t.connect}
                    </button>
                    <div className="note">{m.mode === "claude" ? t.byClaude : m.mode === "gemini" ? t.byGemini : t.byRules} {t.nothing}</div>
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="bubble bot note">{t.thinking}</div>}
            {msgs.length === 0 && (
              <div className="starters">
                {t.starters.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}
              </div>
            )}
            <div ref={end} />
          </div>
          <form className="assist-input" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
            <input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t.placeholder} />
            <button className="btn" disabled={busy || !input.trim()}>{t.send}</button>
          </form>
        </div>
      )}
    </>
  );
}
