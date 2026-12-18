"use client";
// Role sandbox: try every role with your own (browser-made) keys. Your browser makes a devnet key
// for the charity, the three signers, the supplier and a donor; they stay in localStorage. The server
// only sees public addresses: it funds them with a little devnet SOL and test dollars, runs the AI
// Auditor (the one role it keeps) and builds the signer transactions. Every other step is signed here
// by the key of the role that acts, so a wrong role simply cannot sign.
import { useEffect, useState } from "react";
import Link from "next/link";
import { AnchorProvider, BN } from "@anchor-lang/core";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { CHAIN, MINT, campaignPda, confirmTx, explorer, getProgram, invoicePda, short, toUnits, usd } from "@/lib/chain";
import { buildDonateTx } from "@/lib/donateTx";
import { tokenBalanceOf } from "@/lib/tokenBalance";
import { refreshChain, useChain } from "@/lib/useChain";
import { useSession } from "@/lib/useSession";
import { programError } from "@/lib/errors";
import { ROLES, ROLE_LABEL, SandboxWalletName, kp, loadBox, newBox, pub, saveBox, signWith, type Box, type Role } from "@/lib/sandbox";

const LINE = { qty: 6, item: "Hygiene kit", unit: 18 };
const GIFT = 120;

async function post<T>(body: unknown): Promise<T> {
  const j = await fetch("/api/sandbox", { method: "POST", body: JSON.stringify(body) }).then((r) => r.json());
  if (j.error) throw new Error(j.error);
  return j as T;
}

export default function Sandbox() {
  const { connection } = useConnection();
  const { state } = useChain();
  const { select, wallet, connect, publicKey } = useWallet();
  const session = useSession();
  const [box, setBox] = useState<Box | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [supplierBal, setSupplierBal] = useState<number | null>(null);
  useEffect(() => setBox(loadBox()), []);
  const save = (b: Box | null) => {
    saveBox(b);
    setBox(b);
  };

  const camp = box?.campaignId ? state?.campaigns.find((c) => c.id === box.campaignId) : undefined;
  const inv = box?.invoice ? state?.invoices.find((i) => i.pda === box.invoice) : undefined;
  useEffect(() => {
    if (box && inv?.status === "paid") tokenBalanceOf(connection, pub(box, "supplier")).then(setSupplierBal);
  }, [box, inv?.status, connection]);

  async function run(label: string, f: (b: Box) => Promise<Box>) {
    if (!box) return;
    setBusy(label);
    setErr("");
    try {
      save(await f(box));
      await refreshChain();
    } catch (e) {
      setErr(programError(e));
    } finally {
      setBusy(null);
    }
  }
  /** Signs with one role's key and sends. */
  async function send(tx: Transaction, k: Keypair) {
    tx.feePayer = k.publicKey;
    tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
    signWith(tx, k);
    const sig = await connection.sendRawTransaction(tx.serialize());
    await confirmTx(connection, sig);
    return sig;
  }
  const programFor = (k: Keypair) =>
    getProgram(new AnchorProvider(connection, { publicKey: k.publicKey, signTransaction: async (t) => signWith(t, k), signAllTransactions: async (ts) => ts.map((t) => signWith(t, k)) }, {}));
  const step = (b: Box, label: string, tx?: string): Box => ({ ...b, steps: [...b.steps, { label, tx }] });

  async function start() {
    setBusy("start");
    setErr("");
    const b = newBox();
    try {
      const addresses = Object.fromEntries(ROLES.filter((r) => r !== "supplier").map((r) => [r, pub(b, r).toBase58()]));
      const { sig } = await post<{ sig: string }>({ action: "fund", addresses });
      save(step(b, "WhiteDon sent a little devnet SOL to each role and 300 test dollars to the donor", sig));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const createCampaign = () =>
    run("campaign", async (b) => {
      const charity = kp(b, "charity");
      const id = 1_000_000_000 + Math.floor(Math.random() * 1_000_000_000);
      const ix = await programFor(charity)
        .methods.createCampaign(new BN(id), 0, false, toUnits(500), `Sandbox · winter kits ${short(charity.publicKey.toBase58())}`, (["signer0", "signer1", "signer2"] as Role[]).map((r) => pub(b, r)), 2, new PublicKey(CHAIN.auditor))
        .accounts({ authority: charity.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID })
        .instruction();
      const sig = await send(new Transaction().add(ix), charity);
      return step({ ...b, campaignId: id }, `Charity opened sandbox campaign #${id} with your three signer keys (2 of 3) and the AI Auditor`, sig);
    });

  const donate = () =>
    run("donate", async (b) => {
      const donor = kp(b, "donor");
      const tx = await buildDonateTx(connection, donor.publicKey, [{ campaignId: b.campaignId!, amount: GIFT }]);
      const sig = await send(tx, donor);
      return step(b, `Donor gave ${usd(GIFT)}; it sits in the campaign's vault, which no person controls`, sig);
    });

  const invoice = () =>
    run("invoice", async (b) => {
      const charity = kp(b, "charity");
      const camp = campaignPda(b.campaignId!);
      const hash = crypto.getRandomValues(new Uint8Array(32));
      const pda = invoicePda(camp, hash);
      const ix = await programFor(charity)
        .methods.submitInvoice([...hash], toUnits(LINE.qty * LINE.unit), pub(b, "supplier"), `${LINE.qty} × ${LINE.item} @ $${LINE.unit}`, "sandbox:demo")
        .accounts({ authority: charity.publicKey, campaign: camp, invoice: pda })
        .instruction();
      const sig = await send(new Transaction().add(ix), charity);
      let next = step({ ...b, invoice: pda.toBase58() }, `Charity posted the supplier's invoice: ${LINE.qty} × ${LINE.item} = ${usd(LINE.qty * LINE.unit)}`, sig);
      const { note } = await post<{ note: { score: number; hold: boolean; verdict: string; tx?: string } | null }>({ action: "audit", invoice: pda.toBase58() });
      if (note) next = step(next, `AI Auditor: ${note.verdict} (risk ${note.score}/100${note.hold ? ", held: every signer must approve" : ""})`, note.tx);
      return next;
    });

  const review = (r: Role, action: "approve" | "veto") =>
    run(r + action, async (b) => {
      const k = kp(b, r);
      const j = await fetch("/api/sign", { method: "POST", body: JSON.stringify({ invoice: b.invoice, signer: k.publicKey.toBase58(), action }) }).then((x) => x.json());
      if (j.error) throw new Error(j.error);
      const sig = await send(Transaction.from(Buffer.from(j.transaction, "base64")), k);
      return step(b, `${ROLE_LABEL[r]} ${action === "veto" ? "vetoed: the money stays in the vault" : j.paid ? "approved; that completed the rule, so the program paid the supplier" : "approved"}`, sig);
    });

  async function pickRole(r: Role) {
    if (!box) return;
    save({ ...box, role: r });
    if (wallet?.adapter.name !== SandboxWalletName) {
      select(SandboxWalletName);
      setTimeout(() => connect().catch(() => {}), 50);
    }
  }

  const signerRoles: Role[] = ["signer0", "signer1", "signer2"];
  const sandboxWallet = wallet?.adapter.name === SandboxWalletName;

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <span className="eyebrow">Role sandbox · devnet</span>
          <h1 style={{ fontSize: 30 }}>Play every role with your own keys</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Your browser makes a test key for the charity, three signers, a supplier and a donor. The keys never leave this browser. Each step below is
            signed by the role that acts, and the program on Solana checks it: a signer key cannot post invoices, the charity cannot approve, and nobody can
            move the vault except by the rules. The AI Auditor is the one role WhiteDon keeps.
          </p>
        </div>
      </div>

      {!box ? (
        <div className="card pad grid" style={{ gap: 12, maxWidth: 640 }}>
          <h2 style={{ fontSize: 20 }}>Start a sandbox</h2>
          <p className="note">Takes a few seconds: six keys are made here, and WhiteDon funds them with devnet SOL (for fees) and test dollars. No real money, and nothing to install.</p>
          <button className="btn" onClick={start} disabled={!!busy}>{busy === "start" ? "Making keys and funding them…" : "Make my six test keys"}</button>
          {err && <div className="verdict hold">{err}</div>}
        </div>
      ) : (
        <div className="c-grid" style={{ marginTop: 0 }}>
          <div className="grid" style={{ gap: 16, alignContent: "start" }}>
            <div className="card pad grid" style={{ gap: 12 }}>
              <h2 style={{ fontSize: 20 }}>The story, one signature at a time</h2>
              <Row n={1} done={!!box.campaignId} title="Charity opens a campaign" who="Charity key">
                <button className="btn sm" onClick={createCampaign} disabled={!!busy || !!box.campaignId}>{busy === "campaign" ? "Signing…" : "Open it"}</button>
              </Row>
              <Row n={2} done={!!camp && camp.raised > 0} title={`A donor gives ${usd(GIFT)}`} who="Donor key">
                <button className="btn sm" onClick={donate} disabled={!!busy || !box.campaignId || (camp?.raised ?? 0) > 0}>{busy === "donate" ? "Signing…" : "Give"}</button>
              </Row>
              <Row n={3} done={!!box.invoice} title="Charity posts the supplier's invoice; the AI Auditor reviews it" who="Charity key, then WhiteDon's auditor key">
                <button className="btn sm" onClick={invoice} disabled={!!busy || !camp || camp.raised === 0 || !!box.invoice}>{busy === "invoice" ? "Signing…" : "Post invoice"}</button>
              </Row>
              <Row n={4} done={inv?.status !== undefined && inv.status !== "pending"} title={inv?.aiHeld ? "Signers decide: held, so all three must approve" : "Signers decide: 2 of 3 to pay, one veto stops it"} who="Each signer's own key">
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {signerRoles.map((r, i) => {
                    const done = inv?.approvals.includes(i);
                    const off = !!busy || !inv || inv.status !== "pending" || !inv.audited || done;
                    return (
                      <span key={r} className="row" style={{ gap: 4 }}>
                        <button className="btn ok sm" disabled={off} onClick={() => review(r, "approve")}>{done ? `✓ Signer ${i + 1}` : `Approve as Signer ${i + 1}`}</button>
                        {i === 2 && <button className="btn danger sm" disabled={off} onClick={() => review(r, "veto")}>Veto as Signer 3</button>}
                      </span>
                    );
                  })}
                </div>
              </Row>
              {inv?.status === "paid" && (
                <div className="verdict fair">
                  Paid: the supplier&apos;s own key now holds {supplierBal === null ? "…" : usd(supplierBal, 2)} test dollars, sent by the program, not by a person. <Link className="x" href={"/track/" + inv.pda}>See the whole trail →</Link>
                </div>
              )}
              {inv?.status === "vetoed" && <div className="verdict hold">Vetoed. The {usd(inv.amount)} stays in the vault; one veto is final.</div>}
              {err && <div className="verdict hold">{err}</div>}
            </div>

            <div className="card pad">
              <h3 style={{ fontSize: 17, marginBottom: 6 }}>What happened on Solana</h3>
              {box.steps.map((s, i) => (
                <div className="li" key={i}>
                  <span>{s.label}</span>
                  {s.tx && <a className="x mono" href={explorer("tx", s.tx)} target="_blank" rel="noreferrer">{short(s.tx)} ↗</a>}
                </div>
              ))}
            </div>
          </div>

          <aside className="card pad grid" style={{ gap: 12, position: "sticky", top: 90, alignContent: "start" }}>
            <h3 style={{ fontSize: 18 }}>Use a role in the real panels</h3>
            <p className="note">
              Pick a role: the <b>WhiteDon Sandbox</b> wallet then signs with that key everywhere on the site. Sign in with it to open the signer panel or the
              invoice review, limited to your sandbox campaign.
            </p>
            {ROLES.map((r) => (
              <button key={r} type="button" className={`wm-item ${sandboxWallet && box.role === r ? "on" : ""}`} aria-pressed={sandboxWallet && box.role === r} onClick={() => pickRole(r)}>
                <b>{ROLE_LABEL[r]}</b> <span className="mono note">{short(pub(box, r).toBase58())}</span>
                {sandboxWallet && box.role === r && <span className="chip ok" style={{ marginLeft: 6 }}>in use</span>}
              </button>
            ))}
            {sandboxWallet && publicKey && (
              <div className="grid" style={{ gap: 8 }}>
                {session.active ? (
                  <div className="note">✓ Signed in as {ROLE_LABEL[box.role]}.</div>
                ) : (
                  <button className="btn sm" disabled={!!busy} onClick={() => session.signIn().catch((e) => setErr((e as Error).message))}>Sign in as {ROLE_LABEL[box.role]}</button>
                )}
                <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
                  <Link className="btn ghost sm" href="/signers">Signer panel →</Link>
                  <Link className="btn ghost sm" href="/review">Invoice review →</Link>
                </div>
              </div>
            )}
            <button
              className="btn ghost sm"
              onClick={() => {
                if (confirm("Forget these six test keys? Their sandbox campaign stays on devnet.")) save(null);
              }}
            >
              Start over with new keys
            </button>
          </aside>
        </div>
      )}
    </>
  );
}

function Row({ n, done, title, who, children }: { n: number; done: boolean; title: string; who: string; children: React.ReactNode }) {
  return (
    <div className="li" style={{ alignItems: "center", flexWrap: "wrap", gap: 10 }}>
      <div style={{ flex: "1 1 260px" }}>
        <b>{done ? "✓" : n + "."} {title}</b>
        <div className="note">Signed by: {who}</div>
      </div>
      {children}
    </div>
  );
}
