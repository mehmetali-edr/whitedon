"use client";
// How an organization gets verified: it signs its application in its own wallet (a memo on Solana) and
// the verification desk checks the licence off line. Open to any connected wallet; no role needed.
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { explorer } from "@/lib/chain";
import { orgPost, useOrgs } from "@/lib/useOrgs";
import { sendMemo } from "@/lib/walletMemo";

export function useMyApplication() {
  const { publicKey } = useWallet();
  const me = publicKey?.toBase58();
  const list = Object.values(useOrgs()?.orgs ?? {}).filter((o) => o.wallet === me && o.signedWith === "wallet");
  return list.find((o) => o.status === "verified") ?? list[0] ?? null;
}

export default function OrgApply() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const { setVisible } = useWalletModal();
  const mine = useMyApplication();
  const [f, setF] = useState({ name: "", licenseNo: "", authority: "" });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const ready = f.name.trim().length > 2 && f.licenseNo.trim().length > 2 && f.authority.trim().length > 2;

  async function submit() {
    setBusy(true);
    setErr("");
    try {
      const body = { wallet: wallet.publicKey!.toBase58(), name: f.name.trim(), licenseNo: f.licenseNo.trim(), authority: f.authority.trim() };
      const { memo } = await orgPost<{ memo: string }>({ action: "apply-memo", ...body });
      const sig = await sendMemo(connection, wallet, memo);
      await orgPost({ action: "apply", sig, ...body });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card pad grid" id="apply" style={{ gap: 10, maxWidth: 640, margin: "18px auto" }}>
      <h2 style={{ fontSize: 21 }}>Run an organization? Apply for verification</h2>
      {mine?.status === "verified" ? (
        <div className="verdict fair">{mine.name} is verified for this wallet. Sign in above to continue.</div>
      ) : mine ? (
        <div className="verdict wait">
          The application of <b>{mine.name}</b> is waiting for the verification desk. <a className="x" href={explorer("tx", mine.applyTx)} target="_blank" rel="noreferrer">Your signed application ↗</a>
        </div>
      ) : (
        <>
          <p className="note">Sign the application with your organization&apos;s own wallet. The desk checks the licence, and only then can that wallet open campaigns. Your name, licence number and wallet are public. Please do not enter another organization&apos;s details.</p>
          <label className="grid" style={{ gap: 4 }}><span className="note">Organization</span><input className="input" maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
          <label className="grid" style={{ gap: 4 }}><span className="note">Licence or registration number</span><input className="input" maxLength={40} value={f.licenseNo} onChange={(e) => setF({ ...f, licenseNo: e.target.value })} /></label>
          <label className="grid" style={{ gap: 4 }}><span className="note">Authority that issued it</span><input className="input" maxLength={80} value={f.authority} onChange={(e) => setF({ ...f, authority: e.target.value })} /></label>
          {wallet.publicKey ? (
            <button className="btn" disabled={busy || !ready} onClick={submit}>{busy ? "Waiting for your wallet…" : "Sign the application"}</button>
          ) : (
            <button className="btn" onClick={() => setVisible(true)}>Connect wallet to apply</button>
          )}
        </>
      )}
      {err && <div className="verdict hold">{err}</div>}
    </div>
  );
}
