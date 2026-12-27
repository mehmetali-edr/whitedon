"use client";
// For charities: who WhiteDon is for, how it works for an organisation, the business model, and a
// pilot request form (saved in the app's store; no email service).
import Link from "next/link";
import { useState } from "react";

const STEPS = [
  { t: "Get verified", d: "Apply with your licence number. The verification desk checks it and signs the result on chain; donors see the badge. (No organization is verified yet: the ones in this demo are fictional.)" },
  { t: "Open a campaign", d: "Pick three signers, one of them an independent professional, and a threshold. The vault belongs to the program, not to you or us." },
  { t: "Order, then invoice", d: "Place the purchase order first, the supplier confirms it, and the invoice is matched to it. The AI Auditor checks prices against the index and the pre-disaster baseline." },
  { t: "Signers release", d: "Two of three signers approve in their own wallets (all three if the Auditor holds it). One veto stops it. Small emergency invoices can go on the disaster fast path." },
  { t: "Prove delivery", d: "A delivery photo and the last-mile code at the distribution point close the loop. Every donor sees what their share paid for." },
];

const TIERS = [
  { name: "Community", price: "Free", who: "Small and local groups", items: ["Up to 2 live campaigns", "AI Auditor and signer flow", "Public ledger and donor receipts", "Community support"] },
  { name: "Organisation", price: "$49 / month", who: "Licensed NGOs and foundations", items: ["Unlimited campaigns", "Purchase orders, price index, depot", "Disaster fast path and live disaster feed", "CSV export for your accountant"] },
  { name: "CSR & networks", price: "Custom", who: "Companies and NGO networks", items: ["Many organisations under one programme", "Multisig signers (e.g. Squads)", "Impact reports for sponsors", "Onboarding and SLA"] },
];

export default function ForCharities() {
  const [f, setF] = useState({ org: "", name: "", contact: "", kind: "Licensed NGO", size: "Under $100k a year", message: "", website: "" });
  const [state, setState] = useState<"idle" | "busy" | "done" | string>("idle");
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setState("busy");
    const r = await fetch("/api/pilot", { method: "POST", body: JSON.stringify(f) }).then((x) => x.json()).catch(() => ({ error: "Network error" }));
    setState(r.error ? r.error : "done");
  }

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Show donors where every dollar went, without extra paperwork</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 760 }}>
            WhiteDon is for licensed NGOs, foundations, mosque and community associations, and companies running CSR programmes. Donations wait in a vault that only the program can open; suppliers are paid after an AI check and your own signers. Donors pay no fee.
          </p>
        </div>
        <a className="btn" href="#pilot">Request a pilot</a>
      </div>

      <section className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))" }}>
        <div className="card pad grid" style={{ gap: 6 }}><b>Licensed NGOs</b><span className="note">Earn trust faster in a disaster: donors see the vault, the invoices and the delivery proof.</span></div>
        <div className="card pad grid" style={{ gap: 6 }}><b>Zakat committees and mosques</b><span className="note">Zakat kept apart and paid only to causes that serve a class of recipients (asnaf), with a receipt for each payout.</span></div>
        <div className="card pad grid" style={{ gap: 6 }}><b>CSR teams</b><span className="note">One programme across many partner charities, with reports sponsors can verify themselves.</span></div>
        <div className="card pad grid" style={{ gap: 6 }}><b>Suppliers</b><span className="note">Confirm orders with a wallet or a one-time code and get paid on chain, no chasing.</span></div>
      </section>

      <section className="card pad grid" style={{ gap: 12, marginTop: 18 }}>
        <h2 style={{ fontSize: 21 }}>How it works for your organisation</h2>
        <ol className="track" style={{ marginTop: 4 }}>
          {STEPS.map((s, i) => (
            <li key={s.t}>
              <span className="chip brand" style={{ justifySelf: "start" }}>{i + 1}</span>
              <div><b>{s.t}</b><div className="note">{s.d}</div></div>
            </li>
          ))}
        </ol>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link className="btn ghost sm" href="/sandbox">Try every role in the sandbox</Link>
          <Link className="btn ghost sm" href="/demo">Watch the demo</Link>
          <Link className="btn ghost sm" href="/org/desk">Verification desk</Link>
        </div>
      </section>

      <section className="grid" style={{ gap: 12, marginTop: 18 }}>
        <h2 style={{ fontSize: 21 }}>Business model</h2>
        <div className="note" style={{ maxWidth: 760 }}>
          <b>0% fee to donors</b>: every dollar a donor gives reaches the vault. Charities pay a subscription for the tools around it, and can add an independent audit. These are pilot prices we want to test. Nobody pays them today, and they can change.
        </div>
        <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
          {TIERS.map((t) => (
            <div key={t.name} className="card pad grid" style={{ gap: 8 }}>
              <div className="row between"><b>{t.name}</b><span className="chip">Pilot price, to be tested</span></div>
              <div style={{ fontSize: 26, fontWeight: 800 }}>{t.price}</div>
              <div className="note">{t.who}</div>
              <ul style={{ margin: 0, paddingLeft: 18 }} className="note">{t.items.map((x) => <li key={x}>{x}</li>)}</ul>
            </div>
          ))}
        </div>
        <div className="card pad row between wrap" style={{ gap: 8 }}>
          <span><b>Audit add-on (planned)</b> · an independent accountant would review a campaign&apos;s invoices and sign the report on chain. No accountant has joined yet. Pilot price: from $250 per campaign, to be tested.</span>
          <span className="note">Network fees on Solana are fractions of a cent and are covered by the platform.</span>
        </div>
      </section>

      <section id="pilot" className="card pad grid" style={{ gap: 10, marginTop: 18, scrollMarginTop: 90 }}>
        <h2 style={{ fontSize: 21 }}>Request a pilot</h2>
        <div className="note">Tell us about your organisation. We set up a first campaign with you on devnet, then on mainnet. We only use these details to reach you.</div>
        {state === "done" ? (
          <div className="verdict fair">Thank you. We received your request and will get back to you.</div>
        ) : (
          <form className="grid" style={{ gap: 10 }} onSubmit={send}>
            <div className="cards" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 10 }}>
              <input className="input" required placeholder="Organisation" value={f.org} onChange={(e) => setF({ ...f, org: e.target.value })} />
              <input className="input" placeholder="Your name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              <input className="input" required placeholder="Email or phone" value={f.contact} onChange={(e) => setF({ ...f, contact: e.target.value })} />
              <select className="input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>
                {["Licensed NGO", "Foundation", "Faith community", "Company (CSR)", "Other"].map((x) => <option key={x}>{x}</option>)}
              </select>
              <select className="input" value={f.size} onChange={(e) => setF({ ...f, size: e.target.value })}>
                {["Under $100k a year", "$100k to $1M a year", "Over $1M a year"].map((x) => <option key={x}>{x}</option>)}
              </select>
            </div>
            <textarea className="input" rows={4} placeholder="What would you like to run on WhiteDon?" value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} />
            <input type="text" name="website" tabIndex={-1} autoComplete="off" style={{ display: "none" }} value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} />
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn" disabled={state === "busy"}>{state === "busy" ? "Sending…" : "Request a pilot"}</button>
              {state !== "idle" && state !== "busy" && <span className="note" style={{ color: "var(--bad)" }}>{state}</span>}
            </div>
          </form>
        )}
      </section>
    </>
  );
}
