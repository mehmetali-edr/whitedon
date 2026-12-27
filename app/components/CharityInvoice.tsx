"use client";
// Post a supplier's invoice for a campaign the charity runs from its own wallet. The file stays the
// source: its SHA-256 is the invoice's hash on Solana, and the AI Auditor reads the same file.
import Link from "next/link";
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { cleanName, ended, fundOf, short, usd, type CampaignView } from "@/lib/chain";
import { sha256File } from "@/lib/memo";
import { MAX_INVOICE_FILE, INVOICE_MIME, invoiceLine, isTestCampaign, payableSuppliers } from "@/lib/ownCampaign";
import { postInvoice, tagInvoice } from "@/lib/ownInvoice";
import { useChain } from "@/lib/useChain";
import { campaignName } from "./Bits";
import { ASNAF, zakatEligible } from "@/lib/zakat";

const today = () => new Date().toISOString().slice(0, 10);

export default function CharityInvoice({ campaigns, busy, own }: {
  campaigns: CampaignView[];
  busy: string | null;
  own: (key: string, f: () => Promise<{ text: string; sig?: string }>) => void;
}) {
  const { state } = useChain();
  const { connection } = useConnection();
  const wallet = useWallet();
  const [id, setId] = useState(0);
  const [payee, setPayee] = useState("");
  const [f, setF] = useState({ qty: "", item: "", unit: "", invoiceNo: "", date: today(), ettn: "" });
  const [file, setFile] = useState<File | null>(null);
  const [sha, setSha] = useState("");
  const [phase, setPhase] = useState("");
  const [round, setRound] = useState(0); // a fresh file box after each posted invoice
  const [asnaf, setAsnaf] = useState(0);
  const [tags, setTags] = useState<Record<string, number>>({});
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const open = campaigns.filter((c) => !ended(c));
  const c = open.find((x) => x.id === id) ?? open[open.length - 1];
  if (!c) return <aside className="card pad note">Your campaigns have ended, so no more invoices can be paid.</aside>;
  const reg = state?.registry;
  const suppliers = payableSuppliers(c, reg);
  const chosen = suppliers.some((s) => s.wallet === payee) ? payee : "";
  const line = invoiceLine(f);
  const fileBad = file && (file.size > MAX_INVOICE_FILE ? "The file is larger than 4 MB." : !INVOICE_MIME.test(file.type) ? "The invoice must be a PDF or a photo." : null);
  const todo = !chosen ? "Choose the supplier." : "error" in line ? line.error : !file ? "Attach the invoice file." : fileBad;

  return (
    <aside className="card pad grid" style={{ gap: 12 }}>
      <h3 style={{ fontSize: 18 }}>Post a supplier&apos;s invoice</h3>
      <div className="note">Signed in your own wallet, as the charity. WhiteDon only prepares the transaction.</div>
      <label className="grid" style={{ gap: 6 }}><span className="note">Campaign</span>
        <select className="input" value={c.id} onChange={(e) => setId(Number(e.target.value))}>
          {open.map((x) => <option key={x.id} value={x.id}>{campaignName(x.id)}</option>)}
        </select></label>
      <div className="note">In the vault: {usd(fundOf(c).vault, 2)}{c.zakatRaised > 0 ? fundOf(c).known ? ` · zakat ${usd(fundOf(c).zakat!, 2)} (only for asnaf-tagged invoices) · general ${usd(fundOf(c).general!, 2)}` : " · zakat and general split not known (the zakat ledger could not be read)" : ""}</div>
      {zakatEligible(c.category) && (
        <label className="grid" style={{ gap: 6 }}><span className="note">Who it serves (asnaf), for zakat: your charity&apos;s own assessment</span>
          <select className="input" value={asnaf} onChange={(e) => setAsnaf(Number(e.target.value))}>
            <option value={0}>Not for zakat: pay it from the general gifts</option>
            {ASNAF.map((a, i) => <option key={a.key} value={i + 1}>{a.name} ({a.en})</option>)}
          </select>
          <span className="note">{asnaf ? "The program may pay this invoice from the campaign's zakat. The tag is your assessment, shown as such; it is not a ruling." : c.zakatRaised > 0 ? `Untagged, it can only use the general gifts (${fundOf(c).known ? usd(fundOf(c).general!, 2) : "amount not known"} left).` : "Untagged invoices use the general gifts."}</span>
        </label>
      )}
      {c.rules && !c.rules.accepted && <div className="verdict hold">The independent signer has not accepted the seat yet. You can post the invoice, but nothing can be paid before that.</div>}
      <label className="grid" style={{ gap: 6 }}><span className="note">Supplier, from the <Link className="x" href="/registry">registry</Link> (paid directly)</span>
        <select className="input" value={chosen} onChange={(e) => setPayee(e.target.value)}>
          <option value="">Choose one</option>
          {suppliers.map((s) => <option key={s.wallet} value={s.wallet}>{cleanName(s.legalName)}{s.sandbox ? " · test role" : ` · VKN ${s.vkn}`} · {short(s.wallet)}</option>)}
        </select></label>
      {isTestCampaign(c, reg) && <div className="note">This is a test campaign, so test suppliers from the sandbox can be paid too.</div>}
      {!suppliers.length && state && <div className="note">No supplier in the registry can be paid by this campaign yet. The supplier applies there with its own wallet, and the desk verifies it.</div>}
      <label className="grid" style={{ gap: 6 }}><span className="note">Item</span>
        <input className="input" maxLength={80} value={f.item} placeholder="e.g. Hygiene kit" onChange={set("item")} /></label>
      <div className="row">
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Qty</span>
          <input className="input" type="number" min={1} step={1} value={f.qty} onChange={set("qty")} /></label>
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Unit price ($)</span>
          <input className="input" type="number" min={0.01} step={0.01} value={f.unit} onChange={set("unit")} /></label>
      </div>
      <div className="row">
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Invoice no.</span>
          <input className="input" maxLength={30} value={f.invoiceNo} onChange={set("invoiceNo")} /></label>
        <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Date</span>
          <input className="input" type="date" value={f.date} onChange={set("date")} /></label>
      </div>
      <label className="grid" style={{ gap: 6 }}><span className="note">e-Fatura / e-Arşiv ETTN (optional)</span>
        <input className="input mono" maxLength={36} value={f.ettn} onChange={set("ettn")} /></label>
      <label className="grid" style={{ gap: 6 }}><span className="note">Invoice file (PDF or photo, up to 4 MB)</span>
        <input key={round} className="input" type="file" accept="application/pdf,image/*" onChange={async (e) => {
          const x = e.target.files?.[0] ?? null;
          setFile(x);
          setSha(x ? await sha256File(x) : "");
        }} /></label>
      {sha && <div className="note mono" style={{ fontSize: 11, wordBreak: "break-all" }}>sha256 {sha}<br />This fingerprint becomes the invoice&apos;s hash on Solana.</div>}
      <div className="row between"><span className="note">Total</span><b>{"error" in line ? "–" : usd(line.total, 2)}</b></div>
      <button className="btn" disabled={busy !== null || !!todo} onClick={() => own("own-invoice", async () => {
        try {
          const r = await postInvoice(connection, wallet, c.authority, { ...f, campaign: c.id, payee: chosen, qty: Number(f.qty), unit: Number(f.unit), ...(asnaf ? { asnaf } : {}) }, file!, setPhase);
          setF({ qty: "", item: "", unit: "", invoiceNo: "", date: today(), ettn: "" });
          setFile(null);
          setSha("");
          setRound(round + 1);
          setAsnaf(0);
          return { text: r.note ? `Invoice posted from your wallet. AI Auditor: ${r.note.verdict} (risk ${r.note.score}/100)` : "Invoice posted from your wallet. Run the AI Auditor to have it reviewed.", sig: r.sig };
        } finally {
          setPhase("");
        }
      })}>{busy === "own-invoice" ? phase || "Working…" : "Post the invoice (sign)"}</button>
      {todo && busy === null && <div className="note">{todo}</div>}
      {(() => {
        // invoices already on Solana, still waiting, in this zakat campaign, with no asnaf tag yet
        const untagged = zakatEligible(c.category) ? (state?.invoices ?? []).filter((i) => i.campaign === c.id && i.status === "pending" && !i.asnaf && !i.withdrawn && !i.approvals.length) : [];
        if (!untagged.length) return null;
        return (
          <div className="grid" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 10 }}>
            <b style={{ fontSize: 15 }}>Tag an invoice already on Solana</b>
            <div className="note">Only a tagged invoice may be paid from the zakat. A tag is your charity&apos;s own assessment, it can be added only before any signer approves, and it cannot be changed afterwards.</div>
            {untagged.map((i) => (
              <div key={i.pda} className="row wrap" style={{ gap: 8 }}>
                <span className="note" style={{ flex: "1 1 200px" }}>{i.description} · {usd(i.amount, 2)} · <span className="mono">{short(i.pda)}</span></span>
                <select className="input" style={{ maxWidth: 220 }} value={tags[i.pda] ?? 0} onChange={(e) => setTags({ ...tags, [i.pda]: Number(e.target.value) })} aria-label="Asnaf for this invoice">
                  <option value={0}>Choose the asnaf</option>
                  {ASNAF.map((a, k) => <option key={a.key} value={k + 1}>{a.name} ({a.en})</option>)}
                </select>
                <button className="btn sm" disabled={busy !== null || !tags[i.pda]} onClick={() => own("tag-" + i.pda, async () => {
                  const sig = await tagInvoice(connection, wallet, c.authority, i.pda, tags[i.pda]);
                  return { text: `Tagged ${ASNAF[tags[i.pda] - 1]?.name} from your wallet. The program may now pay it from the zakat.`, sig };
                })}>{busy === "tag-" + i.pda ? "Waiting for your wallet…" : "Tag it (sign)"}</button>
              </div>
            ))}
          </div>
        );
      })()}
      <div className="note">Then your signers decide in their own wallets, and the program pays the supplier. The AI Auditor reads the file (with Google Gemini when it is switched on), and WhiteDon does not store it, so keep your copy. Purchase orders are not available for your own campaigns yet.</div>
    </aside>
  );
}
