"use client";
// Transactions WhiteDon server keys signed, newest first, each with its Solana signature.
import { useEffect, useState } from "react";
import Link from "next/link";
import { explorer, short } from "@/lib/chain";

type Entry = { at: number; sig: string; keys: string[]; actions: string[] };

export default function AuditLogPage() {
  const [data, setData] = useState<{ entries: Entry[]; digest: string } | null>(null);
  useEffect(() => {
    fetch("/api/audit-log").then((r) => r.json()).then(setData).catch(() => setData({ entries: [], digest: "" }));
  }, []);
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>What WhiteDon&apos;s server signed</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 760 }}>
            The server holds a few devnet keys: the demo charity, the AI Auditor, the demo signers and suppliers, and the sandbox test registrar.
            Transactions they sign through the server&apos;s send path are listed here with their signatures, so you can check each one on Solana. A few
            one-time registrations are sent another way and are not listed, and the list keeps the newest 400.
          </p>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 760 }}>
            <b>In demo mode the server plays every role</b>, the independent signer included: those keys are marked &quot;demo&quot; below and
            act only on test campaigns. In the role sandbox your browser holds the role keys, and the server&apos;s sandbox test registrar verifies
            them for test campaigns. On the sample campaigns with the <Link className="x" href="/registry">new rules</Link>, the server holds two of the
            three signer keys (the field and community signers), but it cannot complete a payout: every payout also needs the independent signer
            (<span className="mono">FAkj…VJWq</span>), whose key is not on the server. That signer and the sample suppliers are test entries verified
            by the server&apos;s sandbox test registrar, so on chain these are test campaigns. A real campaign needs an independent signer and suppliers
            verified by the verification desk (<span className="mono">3N3b…91tR</span>), whose key is not on the server either.
          </p>
        </div>
      </div>
      <div className="card pad grid" style={{ gap: 4 }}>
        {!data && <div className="note">Loading…</div>}
        {data && !data.entries.length && <div className="note">Nothing signed by a server key since the log started.</div>}
        {data?.entries.map((e) => (
          <div className="li" key={e.sig} style={{ flexWrap: "wrap", gap: 8 }}>
            <div style={{ minWidth: 0, flex: "1 1 320px" }}>
              <b className="mono" style={{ fontSize: 13 }}>{e.actions.join(" + ")}</b>
              <div className="note">signed by {e.keys.join(", ")} · {new Date(e.at * 1000).toLocaleString("en-GB")}</div>
            </div>
            <a className="x mono" href={explorer("tx", e.sig)} target="_blank" rel="noreferrer">{short(e.sig)} ↗</a>
          </div>
        ))}
        {data?.digest && <div className="note" style={{ marginTop: 8 }}>Log fingerprint: <span className="mono">{data.digest}</span></div>}
      </div>
    </>
  );
}
