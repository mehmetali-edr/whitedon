"use client";
import { useEffect, useRef, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { metaById } from "@/lib/catalog";
import { usd } from "@/lib/chain";
import { confirmTx } from "@/lib/chain";
import { buildDonateTx, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { refreshChain } from "@/lib/useChain";
import { TxLink } from "./Bits";

type Allocation = { campaignId: number; amount: number; reason: string };
type Msg =
  | { role: "user"; text: string }
  | { role: "bot"; text: string; plan?: Allocation[]; mode?: string; sig?: string; error?: boolean; faucet?: boolean };

const STARTERS = [
  "I have $100. Send it where it's needed most.",
  "$60 for kids' education and animals",
  "I want to help earthquake families with $250",
];

export default function DonationAssistant() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([
    { role: "bot", text: "Hi! Tell me what you care about and your budget. I'll suggest a split across verified campaigns, and you approve it once in your wallet." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const { setVisible } = useWalletModal();

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [msgs, open]);

  async function ask(text: string) {
    if (!text.trim() || busy) return;
    setInput("");
    setMsgs((m) => [...m, { role: "user", text }]);
    setBusy(true);
    try {
      const r = await fetch("/api/assistant", { method: "POST", body: JSON.stringify({ text }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setMsgs((m) => [...m, { role: "bot", text: j.reply, plan: j.allocations, mode: j.mode }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "bot", text: (e as Error).message || "Something went wrong.", error: true }]);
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
      if (problem) {
        setMsgs((m) => [...m, { role: "bot", text: problem.reason, error: true, faucet: problem.faucet }]);
        return;
      }
      const sig = await sendTransaction(tx, connection);
      await confirmTx(connection, sig);
      setMsgs((m) => [...m, { role: "bot", text: `Done! ${usd(total)} went to ${plan.filter((a) => a.amount > 0).length} campaigns in one transaction. Each one has a public receipt.`, sig }]);
      refreshChain();
    } catch (e) {
      setMsgs((m) => [...m, { role: "bot", text: programError(e), error: true }]);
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
      setMsgs((m) => [...m, { role: "bot", text: "Added 500 test dollars and a little SOL for fees. Press the donate button above again.", sig: j.sig }]);
    } catch (e) {
      setMsgs((m) => [...m, { role: "bot", text: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button className="assist-fab" onClick={() => setOpen(!open)} aria-label="Open donation assistant">
        {open ? "×" : <><span className="pulse" style={{ background: "#fff" }} /> Ask where to give</>}
      </button>
      {open && (
        <div className="assist card" role="dialog" aria-label="Donation assistant">
          <div className="assist-head">
            <b>Donation assistant</b>
            <span className="note">Suggests only. You approve in your wallet.</span>
          </div>
          <div className="assist-body">
            {msgs.map((m, i) => (
              <div key={i} className={`bubble ${m.role} ${m.role === "bot" && m.error ? "err" : ""}`}>
                <div>{m.text} {m.role === "bot" && m.sig && <TxLink sig={m.sig} />}</div>
                {m.role === "bot" && m.faucet && (
                  <button className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={topUp}>Get 500 test dollars</button>
                )}
                {m.role === "bot" && m.plan && (
                  <div className="plan">
                    {m.plan.map((a) => {
                      const meta = metaById(a.campaignId);
                      return (
                        <div className="plan-row" key={a.campaignId}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={meta?.photo} alt="" />
                          <div style={{ minWidth: 0 }}>
                            <b>{meta?.title}</b>
                            <div className="note">{a.reason}</div>
                          </div>
                          <label className="amt">$
                            <input type="number" min={0} value={a.amount} onChange={(e) => edit(i, a.campaignId, Math.max(0, Number(e.target.value)))} aria-label={`Amount for ${meta?.title}`} />
                          </label>
                        </div>
                      );
                    })}
                    <button className="btn" disabled={busy} onClick={() => confirm(m.plan!)}>
                      {publicKey ? `Donate ${usd(m.plan.reduce((s, a) => s + a.amount, 0))} · one approval` : "Connect wallet to donate"}
                    </button>
                    <div className="note">{m.mode === "claude" ? "Planned by Claude." : "Planned by the rule engine."} Nothing moves until you sign.</div>
                  </div>
                )}
              </div>
            ))}
            {busy && <div className="bubble bot note">Thinking…</div>}
            {msgs.length === 1 && (
              <div className="starters">
                {STARTERS.map((s) => <button key={s} onClick={() => ask(s)}>{s}</button>)}
              </div>
            )}
            <div ref={end} />
          </div>
          <form className="assist-input" onSubmit={(e) => { e.preventDefault(); ask(input); }}>
            <input className="input" value={input} onChange={(e) => setInput(e.target.value)} placeholder="e.g. $80 for the quake and trees" />
            <button className="btn" disabled={busy || !input.trim()}>Send</button>
          </form>
        </div>
      )}
    </>
  );
}
