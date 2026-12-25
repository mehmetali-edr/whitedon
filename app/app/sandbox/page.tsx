"use client";
// Role sandbox: try every role with your own (browser-made) keys, on the new rules (v6). Your browser
// makes a devnet key for the charity, three signers (the third is the independent accountant), the
// supplier, a delivery witness and a donor; they stay in localStorage. The server only sees public
// addresses: it funds them, runs the AI Auditor, and its sandbox test registrar verifies this
// sandbox's independent signer, supplier and witness (labelled "sandbox" on chain). Every other step
// is signed here by the key of the role that acts, so a wrong role simply cannot sign.
import { useEffect, useState } from "react";
import Link from "next/link";
import { AnchorProvider, BN } from "@anchor-lang/core";
import { Keypair, PublicKey, Transaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { CHAIN, MINT, campaignPda, cleanName, confirmTx, explorer, getProgram, invoicePda, ruleAccounts, short, toUnits, usd, vknFrom } from "@/lib/chain";
import { acceptSeatIx, adoptRulesIx, confirmDeliveryIx, sha256 } from "@/lib/v6";
import { independentPda, supplierPda, witnessPda } from "@/lib/chain";
import { IndependentPanel, PayeeLabel, Deliveries, RulesBadge } from "@/components/Rules";
import { RegChip } from "@/components/Registry";
import { sha256Hex } from "@/lib/memo";
import { sampleInvoicePdf } from "@/lib/sampleInvoice";
import { SAMPLE_PHOTO } from "@/lib/samples";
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
  // /sandbox#cheat (from "Try to cheat it" on the home page): point at step 3.5 once it can be tried.
  const [cheatMode, setCheatMode] = useState(false);
  useEffect(() => { if (window.location.hash === "#cheat") setCheatMode(true); }, []);
  const cheatReady = !!camp && camp.raised > 0;
  useEffect(() => { if (cheatMode) document.getElementById(cheatReady ? "cheat" : "sandbox-steps")?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [cheatMode, cheatReady, !!box]);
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
      const addresses = Object.fromEntries(ROLES.map((r) => [r, pub(b, r).toBase58()]));
      const { sig } = await post<{ sig: string }>({ action: "fund", addresses });
      save(step(b, "WhiteDon sent a little devnet SOL to each of the seven roles and 300 test dollars to the donor", sig));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const registry = () =>
    run("registry", async (b) => {
      const tag = (k: Keypair) => short(k.publicKey.toBase58()); // each party's own address
      const ind = kp(b, "signer2"), sup = kp(b, "supplier"), wit = kp(b, "witness");
      const reg = state?.registry;
      let next = b;
      if (!reg?.independents.some((x) => x.wallet === ind.publicKey.toBase58())) {
        const ix = await programFor(ind).methods.applyIndependent(`Sandbox accountant ${tag(ind)}`, "Independent signer, test role", "No firm, test data", "TEST-0001").accounts({ wallet: ind.publicKey, independent: independentPda(ind.publicKey) }).instruction();
        next = step(next, "Independent accountant applied to the registry with their own key", await send(new Transaction().add(ix), ind));
      }
      if (!reg?.suppliers.some((x) => x.wallet === sup.publicKey.toBase58())) {
        const nine = String(100000000 + Math.floor(Math.random() * 899999999));
        const ix = await programFor(sup).methods.applySupplier(`Sandbox supplier ${tag(sup)}`, [...new TextEncoder().encode(vknFrom(nine))], "Kestovar (fictional)").accounts({ wallet: sup.publicKey, supplier: supplierPda(sup.publicKey) }).instruction();
        next = step(next, "Supplier applied with a made-up name and a made-up tax number that passes the format check", await send(new Transaction().add(ix), sup));
      }
      if (!reg?.witnesses.some((x) => x.wallet === wit.publicKey.toBase58())) {
        const ix = await programFor(wit).methods.applyWitness(`Sandbox headman ${tag(wit)}`, "Sample distribution point", "Kestovar (fictional)").accounts({ wallet: wit.publicKey, witness: witnessPda(wit.publicKey) }).instruction();
        next = step(next, "Delivery witness applied: a title and an institution, no ID number", await send(new Transaction().add(ix), wit));
      }
      const { sig } = await post<{ sig: string }>({ action: "verify", addresses: { signer2: ind.publicKey.toBase58(), supplier: sup.publicKey.toBase58(), witness: wit.publicKey.toBase58() } });
      return step(next, "The sandbox test registrar verified all three (marked as sandbox entries on chain; real entries need the verification desk's own key)", sig);
    });

  const createCampaign = () =>
    run("campaign", async (b) => {
      const charity = kp(b, "charity");
      const id = 1_000_000_000 + Math.floor(Math.random() * 1_000_000_000);
      const p = programFor(charity);
      const camp = campaignPda(id);
      const ix = await p
        .methods.createCampaign(new BN(id), 0, false, toUnits(500), `Sandbox · winter kits ${short(charity.publicKey.toBase58())}`, (["signer0", "signer1", "signer2"] as Role[]).map((r) => pub(b, r)), 2, new PublicKey(CHAIN.auditor))
        .accounts({ authority: charity.publicKey, mint: MINT, tokenProgram: TOKEN_PROGRAM_ID })
        .instruction();
      // the new rules go on in the same transaction, before any gift can arrive
      const rules = await adoptRulesIx(connection, charity.publicKey, camp, pub(b, "signer2"));
      const sig = await send(new Transaction().add(ix, rules), charity);
      let next = step({ ...b, campaignId: id }, `Charity opened sandbox campaign #${id} on the new rules: 2 of 3 signers, and the independent accountant must be one of them`, sig);
      const ind = kp(b, "signer2");
      next = step(next, "The independent accountant accepted the seat in their own wallet", await send(new Transaction().add(await acceptSeatIx(connection, ind.publicKey, camp)), ind));
      return next;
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
      const sup = pub(b, "supplier");
      // a real file for this run: its number, date and wallets are this run's own, so its hash is unique
      const pdf = sampleInvoicePdf({
        no: `SANDBOX-${b.campaignId}`, date: new Date().toISOString().slice(0, 10), supplier: "Sandbox supplier (test role)", supplierWallet: sup.toBase58(),
        buyer: "Sandbox charity (test role)", campaign: `Sandbox campaign ${b.campaignId}`, line: LINE, run: `${charity.publicKey.toBase58().slice(0, 12)}, ${new Date().toISOString()}`,
      });
      const hash = await sha256(new Blob([pdf]));
      const pda = invoicePda(camp, hash);
      const ix = await programFor(charity)
        .methods.submitInvoice([...hash], toUnits(LINE.qty * LINE.unit), pub(b, "supplier"), `${LINE.qty} × ${LINE.item} @ ${LINE.unit}`, "sandbox:demo")
        .accounts({ authority: charity.publicKey, campaign: camp, invoice: pda })
        .remainingAccounts(ruleAccounts(camp, pub(b, "supplier"), pub(b, "signer2")))
        .instruction();
      const sig = await send(new Transaction().add(ix), charity);
      let next = step({ ...b, invoice: pda.toBase58(), invoicePdf: btoa(String.fromCharCode(...pdf)) }, `Charity posted the supplier's sample invoice: ${LINE.qty} × ${LINE.item} = ${usd(LINE.qty * LINE.unit)}. The hash on chain is the SHA-256 of the PDF made for this run`, sig);
      const { note } = await post<{ note: { score: number; hold: boolean; verdict: string; tx?: string } | null }>({ action: "audit", invoice: pda.toBase58() });
      if (note) next = step(next, `AI Auditor: ${note.verdict} (risk ${note.score}/100${note.hold ? ", held: every signer must approve" : ""})`, note.tx);
      return next;
    });

  /** Shows the program refusing to pay the charity itself. No file here: 32 random bytes stand in for the hash, since the attempt is refused. */
  const cheat = () =>
    run("cheat", async (b) => {
      const charity = kp(b, "charity");
      const camp = campaignPda(b.campaignId!);
      const hash = crypto.getRandomValues(new Uint8Array(32));
      const ix = await programFor(charity)
        .methods.submitInvoice([...hash], toUnits(100), charity.publicKey, "Consulting fee", "sandbox:cheat")
        .accounts({ authority: charity.publicKey, campaign: camp, invoice: invoicePda(camp, hash) })
        .remainingAccounts(ruleAccounts(camp, charity.publicKey))
        .instruction();
      try {
        await send(new Transaction().add(ix), charity);
      } catch (e) {
        return step(b, `Charity tried to invoice its own wallet: refused by the program (${programError(e)})`);
      }
      throw new Error("The program accepted it, which it should not.");
    });

  const [photo, setPhoto] = useState<File | null>(null);
  const deliver = () =>
    run("deliver", async (b) => {
      const w = kp(b, "witness");
      const h = photo ? await sha256(photo) : await sha256(await fetch(SAMPLE_PHOTO.path).then((r) => { if (!r.ok) throw new Error("The sample photo could not be loaded."); return r.blob(); }));
      const ix = await confirmDeliveryIx(connection, w.publicKey, inv!, h, LINE.qty, "ok", pub(b, "signer2").toBase58());
      return step(b, `Village headman (test role) confirmed ${LINE.qty} kits arrived, with the SHA-256 of ${photo ? "your photo" : "the site's sample photo"}`, await send(new Transaction().add(ix), w));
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
  const reg = state?.registry;
  const regEntries = box && reg ? [
    ...reg.independents.filter((e) => e.wallet === pub(box, "signer2").toBase58()),
    ...reg.suppliers.filter((e) => e.wallet === pub(box, "supplier").toBase58()),
    ...reg.witnesses.filter((e) => e.wallet === pub(box, "witness").toBase58()),
  ] : [];
  const regDone = regEntries.length === 3 && regEntries.every((e) => e.active);
  const sandboxWallet = wallet?.adapter.name === SandboxWalletName;

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Play every role with your own keys</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 720 }}>
            Your browser makes a test key for the charity, three signers (one an independent accountant), a supplier, a delivery witness and a donor. The keys never
            leave this browser. Each step below is signed by the role that acts, and the program on Solana checks it: under the new rules nothing is paid without
            the independent accountant, only a registered supplier can be paid, and the charity cannot pay itself. WhiteDon keeps only the AI Auditor and a
            sandbox test registrar, and every transaction they sign is in the <Link className="x" href="/audit-log">server log</Link>.
          </p>
        </div>
      </div>

      {!box ? (
        <div className="card pad grid" style={{ gap: 12, maxWidth: 640 }}>
          <h2 style={{ fontSize: 20 }}>Start a sandbox</h2>
          <p className="note">Takes a few seconds: seven keys are made here, and WhiteDon funds them with devnet SOL (for fees) and test dollars. No real money, and nothing to install.</p>
          <button className="btn" onClick={start} disabled={!!busy}>{busy === "start" ? "Making keys and funding them…" : "Make my seven test keys"}</button>
          {cheatMode && <div className="note">You came to try to cheat. Make the keys first; the steps then lead you to it.</div>}
          {err && <div className="verdict hold">{err}</div>}
        </div>
      ) : (
        <div className="c-grid" style={{ marginTop: 0 }}>
          <div className="grid" style={{ gap: 16, alignContent: "start" }}>
            <div className="card pad grid" style={{ gap: 12 }}>
              <h2 id="sandbox-steps" style={{ fontSize: 20 }}>The story, one signature at a time</h2>
              {cheatMode && !cheatReady && <div className="verdict wait">To try to cheat, first press steps 0, 1 and 2 below (about 30 seconds): they verify the roles, open a campaign and give it a test gift. Then press <b>Try it</b> at step 3.5.</div>}
              <Row n={0} done={regDone} title="Independent accountant, supplier and witness get verified" who="Each applies with its own key; the sandbox test registrar verifies">
                <button className="btn sm" onClick={registry} disabled={!!busy || regDone}>{busy === "registry" ? "Signing…" : "Apply and verify"}</button>
              </Row>
              {reg && regEntries.length > 0 && (
                <div className="note" style={{ paddingLeft: 4 }}>{regEntries.map((e) => <span key={e.pda} style={{ marginRight: 10 }}>{cleanName("name" in e ? e.name : "legalName" in e ? e.legalName : e.title)} <RegChip e={e} /></span>)}</div>
              )}
              <Row n={1} done={!!box.campaignId} title="Charity opens a campaign on the new rules; the independent accepts the seat" who="Charity key, then the independent's key">
                <button className="btn sm" onClick={createCampaign} disabled={!!busy || !!box.campaignId || !regDone}>{busy === "campaign" ? "Signing…" : "Open it"}</button>
              </Row>
              {camp && <div className="row" style={{ gap: 8 }}><RulesBadge c={camp} /></div>}
              {camp && <IndependentPanel c={camp} reg={reg} />}
              <Row n={2} done={!!camp && camp.raised > 0} title={`A donor gives ${usd(GIFT)}`} who="Donor key">
                <button className="btn sm" onClick={donate} disabled={!!busy || !box.campaignId || (camp?.raised ?? 0) > 0}>{busy === "donate" ? "Signing…" : "Give"}</button>
              </Row>
              <Row n={3} done={!!box.invoice} title="Charity posts the supplier's invoice; the AI Auditor reviews it" who="Charity key, then WhiteDon's auditor key">
                <button className="btn sm" onClick={invoice} disabled={!!busy || !camp || camp.raised === 0 || !!box.invoice}>{busy === "invoice" ? "Signing…" : "Post invoice"}</button>
              </Row>
              {inv && <div className="note" style={{ paddingLeft: 4 }}>Invoice to <PayeeLabel payee={inv.payee} reg={reg} /></div>}
              {inv && box.invoicePdf && <RunInvoice pdf={box.invoicePdf} onChain={inv.hash} />}
              <Row id="cheat" hot={cheatMode && cheatReady} n={3.5} done={box.steps.some((s) => s.label.startsWith("Charity tried"))} title="Try to cheat: the charity invoices its own wallet" who="Charity key">
                <button className="btn danger sm" onClick={cheat} disabled={!!busy || !camp || camp.raised === 0}>{busy === "cheat" ? "Trying…" : "Try it"}</button>
              </Row>
              <Row n={4} done={inv?.status !== undefined && inv.status !== "pending"} title={inv?.aiHeld ? "Signers decide: held, so all three must approve" : "Signers decide: 2 of 3, and the independent accountant must be one of them"} who="Each signer's own key">
                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                  {signerRoles.map((r, i) => {
                    const done = inv?.approvals.includes(i);
                    const off = !!busy || !inv || inv.status !== "pending" || !inv.audited || done;
                    return (
                      <span key={r} className="row" style={{ gap: 4 }}>
                        <button className="btn ok sm" disabled={off} onClick={() => review(r, "approve")}>{done ? `✓ ${i === 2 ? "Independent" : "Signer " + (i + 1)}` : `Approve as ${i === 2 ? "Independent" : "Signer " + (i + 1)}`}</button>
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
              {inv?.status === "paid" && (
                <Row n={5} done={!!inv.deliveries?.length} title="The village headman confirms the delivery, with a photo" who="Witness key (sandbox entry)">
                  <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                    <input type="file" accept="image/*" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} style={{ maxWidth: 200 }} aria-label="Delivery photo (optional)" />
                    <button className="btn sm" onClick={deliver} disabled={!!busy || !!inv.deliveries?.length}>{busy === "deliver" ? "Signing…" : photo ? "Confirm with this photo" : "Confirm (sample photo)"}</button>
                    {!photo && !inv.deliveries?.length && <span className="note">No photo picked? The site&apos;s <a className="x" href={SAMPLE_PHOTO.path} target="_blank" rel="noreferrer">sample photo</a> is used. It is the same file in every run, so its fingerprint is the same too.</span>}
                  </div>
                </Row>
              )}
              {inv && <Deliveries inv={inv} reg={reg} />}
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
                if (confirm("Forget these seven test keys? Their sandbox campaign stays on devnet.")) save(null);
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

/** This run's own sample invoice: open it, or hash it again and compare with Solana. */
function RunInvoice({ pdf, onChain }: { pdf: string; onChain: string }) {
  const [url, setUrl] = useState("");
  const [sha, setSha] = useState("");
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([Uint8Array.from(atob(pdf), (c) => c.charCodeAt(0))], { type: "application/pdf" }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [pdf]);
  return (
    <div className="row wrap note" style={{ paddingLeft: 4, gap: 10 }}>
      <a className="x" href={url} target="_blank" rel="noreferrer">Open the invoice</a>
      <button type="button" className="linkish note" onClick={async () => setSha(await sha256Hex(await (await fetch(url)).arrayBuffer()))}>Check the fingerprint</button>
      {sha && <span className="fp-result"><span className={`chip ${sha === onChain ? "ok" : "bad"}`}>{sha === onChain ? "✓ Same file as on Solana" : "Does not match"}</span><span className="mono">{sha.slice(0, 16)}…</span></span>}
    </div>
  );
}

function Row({ id, hot, n, done, title, who, children }: { id?: string; hot?: boolean; n: number | string; done: boolean; title: string; who: string; children: React.ReactNode }) {
  return (
    <div id={id} className={`li${hot ? " row-hot" : ""}`} style={{ alignItems: "center", flexWrap: "wrap", gap: 10 }}>
      <div style={{ flex: "1 1 260px" }}>
        <b>{done ? "✓" : n + "."} {title}</b>
        <div className="note">Signed by: {who}</div>
      </div>
      {children}
    </div>
  );
}
