"use client";
// Pages for charities, signers and the verification desk open only to a wallet that holds the role:
// connect it, sign in with Solana (a free signed message), and the server checks the role on chain.
// The API routes behind these pages check the same thing, so hiding the page is not the protection.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useSession } from "@/lib/useSession";
import type { Roles } from "@/lib/siws";
import { Glyph } from "./Glyph";

export type Need = "charity" | "signer" | "desk" | "charity-or-signer";
const holds = (r: Roles, need: Need) =>
  need === "desk" ? r.desk : need === "charity" ? r.charity.length + r.orgs.length > 0 : need === "signer" ? r.signer.length > 0 : r.charity.length + r.signer.length > 0;
const WHO: Record<Need, string> = {
  charity: "the wallet of a verified charity (or of a campaign you run)",
  signer: "a signer's wallet (one listed on a campaign on Solana)",
  desk: "the verification desk's wallet",
  "charity-or-signer": "a charity's or a signer's wallet",
};

export function SignInButton({ className = "btn" }: { className?: string }) {
  const { wallet, signIn } = useSession();
  const { setVisible } = useWalletModal();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!wallet) return <button className={className} onClick={() => setVisible(true)}>Connect wallet</button>;
  return (
    <>
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setErr("");
          try {
            await signIn();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "Check your wallet…" : "Sign in with Solana"}
      </button>
      {err && <div className="verdict hold" style={{ marginTop: 8 }}>{err}</div>}
    </>
  );
}

export default function RoleGate({ need, title, children, more }: { need: Need; title: string; children: ReactNode; /** Shown under the closed gate, e.g. how to get this role. */ more?: ReactNode }) {
  const s = useSession();
  if (s.active && holds(s.roles, need)) return <>{children}</>;
  return (
    <>
    <div className="card pad gate" style={{ maxWidth: 640, margin: "40px auto", display: "grid", gap: 14 }}>
      <h2 style={{ fontSize: 26, display: "flex", alignItems: "center", gap: 10 }}><Glyph name="lock" size={22} /> {title}: connect the authorised wallet</h2>
      <p className="muted">
        This page is for {WHO[need]}. Donors never need to sign in: giving, tracking and the open ledger stay open to everyone.
      </p>
      {!s.loaded ? (
        <div className="note">Checking your session…</div>
      ) : s.active ? (
        <div className="verdict warn">
          Signed in as <span className="mono">{s.address!.slice(0, 4)}…{s.address!.slice(-4)}</span>, but this wallet does not hold this role on Solana.
        </div>
      ) : (
        <div className="row" style={{ gap: 10, flexWrap: "wrap", alignItems: "center" }}>
          <SignInButton />
          <span className="note">Signing in is a free message signature; it moves no funds.</span>
        </div>
      )}
      <div className="note" style={{ borderTop: "1px solid var(--line)", paddingTop: 12 }}>
        Judging or just curious? <Link className="x" href="/sandbox">Open the role sandbox →</Link> Your browser makes a test wallet for each role
        (charity, three signers, supplier, donor) on its own sandbox campaign. Or watch the whole story in <Link className="x" href="/demo">demo mode</Link>.
      </div>
    </div>
    {more}
    </>
  );
}
