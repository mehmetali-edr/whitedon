"use client";
// Anyone can draft. Opening is for an organization the desk verified, from its own wallet: the server
// builds the unsigned transaction, the organization's wallet signs it, and nobody else signs for it.
import { SignInButton } from "@/components/RoleGate";
import { useMyApplication } from "@/components/OrgApply";
import { useSession } from "@/lib/useSession";
import { draftProblem, signerProblem } from "@/lib/openRules";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Transaction } from "@solana/web3.js";
import { useRef, useState } from "react";
import Link from "next/link";
import { CATEGORIES, CAMPAIGNS, CATEGORY_PHOTO, type CampaignMeta } from "@/lib/catalog";
import { cleanName, confirmTx, short, usd } from "@/lib/chain";
import { refreshChain, useChain } from "@/lib/useChain";
import { programError } from "@/lib/errors";
import { TxLink } from "@/components/Bits";
import { useLang } from "@/lib/lang";
import { IconSpark, IconShield, IconPen, IconFileCheck } from "@/components/Icons";
import "./start.css";
import { CatGlyph } from "@/components/Glyph";

type Draft = {
  title: string; category: number; urgent: boolean; goalUsd: number; location: string; org: string; blurb: string;
  lines: { item: string; qty: number; unit: number }[]; mode: "claude" | "gemini" | "rules";
};

const EXAMPLES = {
  en: [
    "Flash floods hit Fernoska tonight, 80 families need tents, blankets and hot meals",
    "Our village school in Quillmere needs a library for 150 kids",
    "Plant 3,000 saplings on the burned hills of Vellamar this spring",
  ],
  tr: [
    "Fernoska'da bu gece sel oldu, 80 aileye çadır, battaniye ve sıcak yemek lazım",
    "Quillmere'deki köy okulumuza 150 çocuk için kütüphane gerekiyor",
    "Vellamar'da yanan tepelere bu bahar 3.000 fidan dikelim",
  ],
};

export default function Start() {
  const review = useRef<HTMLDivElement>(null);
  const lang = useLang();
  const { connection } = useConnection();
  const wallet = useWallet();
  const { state } = useChain();
  const session = useSession();
  const application = useMyApplication();
  const org = session.roles.orgs[0];
  const [independent, setIndependent] = useState("");
  const [others, setOthers] = useState(["", ""]);
  const [unsaved, setUnsaved] = useState<{ id: number; sig: string } | null>(null);
  const independents = (state?.registry?.independents ?? []).filter((i) => i.active).sort((a, b) => Number(a.sandbox) - Number(b.sandbox));
  const chosen = independents.find((i) => i.wallet === independent);
  const [text, setText] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState<"draft" | "open" | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ meta: CampaignMeta; sig: string } | null>(null);

  async function call(body: object) {
    const r = await fetch("/api/campaign-agent", { method: "POST", body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    return j;
  }
  async function makeDraft(t = text) {
    setText(t);
    setBusy("draft");
    setErr(null);
    setOpened(null);
    try {
      setDraft(await call({ action: "draft", text: t, lang }));
      requestAnimationFrame(() => {
        review.current?.focus({ preventScroll: true });
        review.current?.scrollIntoView({ block: "start" });
      });
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const signers = [others[0].trim(), independent, others[1].trim()];
  const words = () => ({ location: draft!.location, blurb: draft!.blurb });
  async function open() {
    if (!draft || !wallet.publicKey) return;
    setBusy("open");
    setErr(null);
    try {
      const me = wallet.publicKey.toBase58();
      const bad = draftProblem(draft) ?? signerProblem(signers, independent, me, state?.registry);
      if (bad) throw new Error(bad);
      const { title, category, urgent, goalUsd, location, blurb } = draft;
      const j = await call({ action: "build", draft: { title, category, urgent, goalUsd, location, blurb }, signers, independent });
      const sig = await wallet.sendTransaction(Transaction.from(Uint8Array.from(atob(j.transaction), (x) => x.charCodeAt(0))), connection);
      await confirmTx(connection, sig);
      setUnsaved({ id: j.id, sig });
      await record(j.id, sig);
    } catch (e) {
      setErr(programError(e));
    } finally {
      setBusy(null);
    }
  }
  /** The campaign is on Solana already; this keeps its story and place. Safe to repeat. */
  async function record(id: number, sig: string) {
    const { meta } = await call({ action: "record", id, words: words() });
    setOpened({ meta, sig });
    setUnsaved(null);
    await refreshChain();
  }
  const set = (patch: Partial<Draft>) => draft && setDraft({ ...draft, ...patch });
  const setLine = (i: number, patch: Partial<Draft["lines"][number]>) => {
    if (!draft) return;
    const lines = draft.lines.map((l, k) => (k === i ? { ...l, ...patch } : l));
    setDraft({ ...draft, lines, goalUsd: Math.ceil(lines.reduce((s, l) => s + l.qty * l.unit, 0) / 100) * 100 });
  };

  return (
    <div className="start-page">
      <section className="start-intro">
        <form className="start-copy" onSubmit={(event) => {
          event.preventDefault();
          if (busy || unsaved) return;
          if (!text.trim()) { document.getElementById("start-story")?.focus(); return; }
          void makeDraft();
        }}>
          <h1>Start a fundraiser</h1>
          <p>Describe the need. We’ll draft your campaign and budget.</p>
          <label htmlFor="start-story">What are you raising funds for?</label>
          <textarea id="start-story" required rows={4} value={text} disabled={busy !== null || !!unsaved}
            onChange={(e) => setText(e.target.value)}
            placeholder={lang === "tr" ? "Örneğin, selden etkilenen 80 aileye çadır ve sıcak yemek lazım." : "For example, 80 families need tents and hot meals after a flood."} />
          <div className="start-examples">
            <span>{lang === "tr" ? "Örnekler" : "Try an example"}</span>
            {EXAMPLES[lang].map((e, i) => (
              <button type="button" key={e} title={e} disabled={busy !== null || !!unsaved}
                onClick={() => { setText(e); document.getElementById("start-story")?.focus(); }}>
                {(lang === "tr" ? ["Sel yardımı", "Kütüphane", "Fidan"] : ["Flood relief", "School library", "Plant trees"])[i]}
              </button>
            ))}
          </div>
          <button className="giving-primary start-submit" type="submit" disabled={busy !== null || !!unsaved}>
            <IconSpark />{busy === "draft" ? "Drafting…" : draft ? "Redraft campaign" : "Draft campaign"}
          </button>
          {err && !draft && <p role="alert" className="verdict hold">{err}</p>}
        </form>
        <img className="start-photo" src="/giving/earthquake-relief.webp" alt="" width="619" height="410" />
      </section>

      {!draft && (
        <section className="start-steps" aria-label="How fundraising works">
          <div><IconPen /><h2>Write a draft</h2><p>Anyone can draft without a wallet.</p></div>
          <div><IconFileCheck /><h2>Review the details</h2><p>Edit the budget. Choose three signers, including one independent signer.</p></div>
          <div><IconShield /><h2>Open the campaign</h2><p>A <Link href="/org#apply">verified organization</Link> signs with its own wallet.</p></div>
        </section>
      )}
      <p className="start-disclosure">Test USDC on Solana devnet. Excluded from homepage totals. WhiteDon cannot sign for you.</p>

      {draft && (
        <div className="c-grid start-review" ref={review} tabIndex={-1} aria-label="Review the draft">
          <div className="card pad grid" style={{ gap: 14 }}>
            <div className="row between wrap"><h2 style={{ fontSize: 19 }}>Review the draft</h2><span className="chip">{draft.mode === "claude" ? "Drafted by Claude" : draft.mode === "gemini" ? "Drafted by Gemini" : "Drafted by rules"}</span></div>
            <label className="grid" style={{ gap: 6 }}><span className="note">Title</span><input className="input" maxLength={64} value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <div className="row wrap">
              <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Cause</span>
                <select className="input" value={draft.category} onChange={(e) => set({ category: Number(e.target.value) })}>
                  {CATEGORIES.map((c, i) => <option key={c.key} value={i}>{c.label}</option>)}
                </select>
              </label>
              <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Location</span><input className="input" value={draft.location} onChange={(e) => set({ location: e.target.value })} /></label>
            </div>
            <div className="note">Organiser: <b>{org ?? "your verified organization"}</b></div>
            <label className="grid" style={{ gap: 6 }}><span className="note">Story</span><textarea className="input" rows={2} value={draft.blurb} onChange={(e) => set({ blurb: e.target.value })} /></label>
            <label className="row"><input type="checkbox" checked={draft.urgent} onChange={(e) => set({ urgent: e.target.checked })} /> Urgent</label>
            <div>
              <span className="note">Budget lines (the AI Auditor will check future invoices against these prices)</span>
              <div className="start-line note"><b>Item</b><b>Quantity</b><b>Unit ($)</b></div>
              {draft.lines.map((l, i) => (
                <div className="start-line" key={i}>
                  <input className="input" aria-label={"Item " + (i+1)} value={l.item} onChange={(e) => setLine(i, { item: e.target.value })} />
                  <input className="input" aria-label={"Quantity " + (i+1)} type="number" value={l.qty} onChange={(e) => setLine(i, { qty: Math.max(1, Number(e.target.value)) })} />
                  <input className="input" aria-label={"Unit price " + (i+1)} type="number" step={0.01} value={l.unit} onChange={(e) => setLine(i, { unit: Math.max(0.01, Number(e.target.value)) })} />
                </div>
              ))}
            </div>
            <div className="grid" style={{ gap: 8 }}>
              <h3 style={{ fontSize: 17 }}>Three signers</h3>
              <div className="note">Two of the three must approve a payout, and the independent signer must be one of them. Any of them can veto. Use three different people; your organization&apos;s own wallet cannot be one.</div>
              <label className="grid" style={{ gap: 4 }}><span className="note">Independent signer, from the <Link className="x" href="/registry">registry</Link></span>
                <select className="input" value={independent} onChange={(e) => setIndependent(e.target.value)}>
                  <option value="">Choose one</option>
                  {independents.map((i) => <option key={i.wallet} value={i.wallet}>{cleanName(i.name)} · {i.sandbox ? "test role" : "verified by the desk"} · {short(i.wallet)}</option>)}
                </select>
              </label>
              {independents.length > 0 && independents.every((i) => i.sandbox) && <div className="note">No professional has joined the registry yet, so today every entry is a test role. A campaign with one is a test campaign.</div>}
              {chosen?.sandbox && <div className="verdict wait">This is a test role, not a real accountant. Whoever holds that key must accept the seat before anything can be paid.</div>}
              {[0, 1].map((i) => (
                <label className="grid" style={{ gap: 4 }} key={i}><span className="note">{i ? "Third" : "Second"} signer&apos;s wallet address</span>
                  <input className="input mono" value={others[i]} maxLength={44} placeholder="Solana address" onChange={(e) => setOthers(others.map((x, k) => (k === i ? e.target.value : x)))} />
                </label>
              ))}
            </div>
          </div>
          <aside className="card ccard start-preview" style={{ position: "sticky", top: 90 }}>
            <div className="ph">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={CAMPAIGNS.find((m) => m.category === draft.category)?.photo ?? CATEGORY_PHOTO[draft.category]} alt="" />
              <div className="chips">
                {draft.urgent && <span className="chip urgent">Urgent</span>}
                <span className="chip"><CatGlyph k={CATEGORIES[draft.category].key} /> {CATEGORIES[draft.category].label}</span>
              </div>
            </div>
            <div className="body">
              <h3>{draft.title}</h3>
              <div className="note">{draft.location} · {org ?? "your verified organization"}</div>
              <div className="row between"><span className="note">Goal</span><b>{usd(draft.goalUsd)}</b></div>
              <div className="note">Two signers must approve each payout, including the independent signer. Each uses their own wallet.</div>
              {err && <div className="verdict hold">{err}</div>}
              {opened ? (
                <div className="verdict fair">
                  Open on Solana devnet as campaign #{opened.meta.id}, signed by your wallet. <TxLink sig={opened.sig} />{" "}
                  <Link className="x" href={`/campaign/${opened.meta.slug}`}>Open its page</Link>
                  <div style={{ marginTop: 6 }}><b>Next:</b> send that page to your independent signer. They accept the seat there with their own wallet; nothing can be paid before that.</div>
                </div>
              ) : unsaved ? (
                <div className="verdict wait">
                  Campaign #{unsaved.id} is on Solana, but its story was not saved here yet. <TxLink sig={unsaved.sig} />
                  <button className="btn sm" style={{ marginTop: 8 }} disabled={busy !== null} onClick={async () => {
                    setBusy("open");
                    setErr(null);
                    try { await record(unsaved.id, unsaved.sig); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
                  }}>Save the story again</button>
                </div>
              ) : org ? (
                <button className="btn" disabled={busy !== null} onClick={open}>{busy === "open" ? "Check your wallet…" : "Open it with my wallet"}</button>
              ) : (
                <div className="grid" style={{ gap: 8 }}>
                  {!session.active ? (
                    <>
                      <div className="note">To open it, sign in with your organization&apos;s verified wallet.</div>
                      <SignInButton />
                    </>
                  ) : application?.status === "pending" ? (
                    <div className="verdict wait">{application.name} is waiting for the verification desk. You can open campaigns once it is approved.</div>
                  ) : (
                    <div className="verdict wait">This wallet does not belong to a verified organization.</div>
                  )}
                  {application?.status !== "pending" && <Link className="btn ghost sm" href="/org#apply">Apply for verification</Link>}
                  <Link className="btn ghost sm" href="/sandbox">Or try it all in the sandbox</Link>
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
