"use client";
// WhiteDon's verification desk: checks a charity's licence off line, then signs the approval.
// The desk signs in its own wallet (the on-chain Config admin key, not the AI Auditor's): approvals
// of charities (memo transactions) and the v6 registries (verify or revoke). The server holds no desk key.
import RoleGate from "@/components/RoleGate";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { sendMemo } from "@/lib/walletMemo";
import { useChain } from "@/lib/useChain";
import { RegistryList } from "@/components/Registry";
import { useState } from "react";
import Link from "next/link";
import { explorer, short } from "@/lib/chain";
import { DESK } from "@/lib/orgTypes";
import { orgPost, useOrgs } from "@/lib/useOrgs";

export default function DeskPage() {
  return (
    <RoleGate need="desk" title="Verification desk">
      <Desk />
    </RoleGate>
  );
}

function Desk() {
  const data = useOrgs();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { state } = useChain();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const all = Object.values(data?.orgs ?? {});
  const pending = all.filter((o) => o.status === "pending");
  const verified = all.filter((o) => o.status === "verified");
  const notApplied = (data?.known ?? []).filter((k) => !data?.orgs[k]);

  async function approve(name: string) {
    setBusy(name);
    setErr(null);
    try {
      const { memo } = await orgPost<{ memo: string }>({ action: "approve-memo", name });
      const sig = await sendMemo(connection, wallet, memo);
      await orgPost({ action: "approve", name, sig });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Verify charities</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            A real organization can take donations only after this desk approves it. A charity signs its application in its own wallet; the desk checks the licence off line and signs the approval
            in its own wallet (desk key <span className="mono">{short(DESK)}</span>, separate from the AI Auditor and never on WhiteDon&apos;s server). Both are memo
            transactions on Solana anyone can check. The desk also verifies independent signers, suppliers and delivery witnesses in the{" "}
            <Link className="x" href="/registry">registry</Link>. The demo's own organizations are fictional samples and are never listed as verified.
          </p>
        </div>
        <Link className="btn white" href="/org">Charity panel</Link>
      </div>

      <div className="c-grid" style={{ marginTop: 0 }}>
        <div className="grid" style={{ gap: 16 }}>
          <div className="card pad grid" style={{ gap: 10 }}>
            <h2 style={{ fontSize: 19 }}>Waiting for approval</h2>
            {pending.length === 0 && <div className="note">No applications waiting. Apply from the <Link className="x" href="/org">charity panel</Link>.</div>}
            {pending.map((o) => (
              <div className="li" key={o.name}>
                <div style={{ minWidth: 0 }}>
                  <b>{o.name}</b>
                  <div className="note">
                    Licence {o.licenseNo} · {o.authority} · wallet <span className="mono">{short(o.wallet)}</span> ·{" "}
                    <a className="x" href={explorer("tx", o.applyTx)} target="_blank" rel="noreferrer">signed application</a>
                    {o.signedWith === "demo" ? " (demo key)" : " (own wallet)"}
                  </div>
                </div>
                <button className="btn sm" disabled={!!busy} onClick={() => approve(o.name)}>{busy === o.name ? "Signing…" : "Sign approval"}</button>
              </div>
            ))}
            {err && <div className="verdict hold">{err}</div>}
          </div>

          <div className="card pad grid" style={{ gap: 6 }}>
            <h2 style={{ fontSize: 19 }}>Verified</h2>
            {!verified.length && <div className="note">None yet.</div>}
            {verified.map((o) => (
              <div className="li" key={o.name}>
                <div style={{ minWidth: 0 }}>
                  <b>{o.name}</b>
                  <div className="note">Licence {o.licenseNo} · {o.authority}</div>
                </div>
                {o.verifyTx && <a className="x note" href={explorer("tx", o.verifyTx)} target="_blank" rel="noreferrer">✓ approval</a>}
              </div>
            ))}
          </div>
        </div>
        {state?.registry && (
          <div style={{ gridColumn: "1 / -1" }}>
            <h2 style={{ fontSize: 21, margin: "8px 0 10px" }}>Registry: verify or revoke</h2>
            <RegistryList reg={state.registry} desk />
          </div>
        )}
        <aside className="card pad" style={{ alignSelf: "start" }}>
          <h3 style={{ fontSize: 16, marginBottom: 6 }}>Not applied yet</h3>
          {notApplied.length === 0 && <div className="note">Nobody is missing: the sample organizations do not apply.</div>}
          {notApplied.map((n) => <div className="li" key={n}><span>{n}</span><span className="note">donations closed</span></div>)}
        </aside>
      </div>
    </>
  );
}
