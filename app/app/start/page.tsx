"use client";
import RoleGate from "@/components/RoleGate";
import { useState } from "react";
import Link from "next/link";
import { CATEGORIES, CATEGORY_PHOTO, type CampaignMeta } from "@/lib/catalog";
import { usd } from "@/lib/chain";
import { refreshChain } from "@/lib/useChain";
import { TxLink } from "@/components/Bits";
import { useLang } from "@/lib/lang";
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

export default function StartPage() {
  return (
    <RoleGate need="charity" title="Start a campaign">
      <Start />
    </RoleGate>
  );
}

function Start() {
  const lang = useLang();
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
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  async function open() {
    if (!draft) return;
    setBusy("open");
    setErr(null);
    try {
      const j = await call({ action: "open", draft });
      setOpened(j);
      await refreshChain();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }
  const set = (patch: Partial<Draft>) => draft && setDraft({ ...draft, ...patch });
  const setLine = (i: number, patch: Partial<Draft["lines"][number]>) => {
    if (!draft) return;
    const lines = draft.lines.map((l, k) => (k === i ? { ...l, ...patch } : l));
    setDraft({ ...draft, lines, goalUsd: Math.ceil(lines.reduce((s, l) => s + l.qty * l.unit, 0) / 100) * 100 });
  };

  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Start a campaign from one sentence</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>
            Describe the need. The agent drafts the title, cause, goal and a priced budget. You review every field, then it opens on Solana devnet with three signers and the AI Auditor attached.
          </p>
        </div>
      </div>

      <div className="verdict wait" style={{ marginBottom: 14 }}>
        <b>A test tool, on the old rules.</b> A campaign opened here runs without the independent signer, supplier registry and delivery witness, and WhiteDon&apos;s own test keys act as the charity and as all three signers. It is not shown on the home page or in any total. To see the new rules, use the <Link className="x" href="/sandbox">role sandbox</Link>.
      </div>
      <div className="card pad grid" style={{ gap: 12 }}>
        <textarea className="input" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={lang === "tr" ? "ör. Fernoska'da bu gece sel oldu, 80 aileye çadır ve sıcak yemek lazım" : "e.g. Flash floods hit Fernoska tonight, 80 families need tents and hot meals"} />
        <div className="row wrap between">
          <div className="filter">
            {EXAMPLES[lang].map((e) => <button key={e} onClick={() => makeDraft(e)} disabled={busy !== null}>{e.slice(0, 42)}…</button>)}
          </div>
          <button className="btn" disabled={!text.trim() || busy !== null} onClick={() => makeDraft()}>
            {busy === "draft" ? "Drafting…" : "Draft campaign"}
          </button>
        </div>
      </div>

      {err && <div className="verdict hold" style={{ marginTop: 16 }}>{err}</div>}

      {draft && (
        <div className="c-grid">
          <div className="card pad grid" style={{ gap: 14 }}>
            <div className="row between"><h2 style={{ fontSize: 19 }}>Review the draft</h2><span className="chip">{draft.mode === "claude" ? "Drafted by Claude" : draft.mode === "gemini" ? "Drafted by Gemini" : "Drafted by rules"}</span></div>
            <label className="grid" style={{ gap: 6 }}><span className="note">Title</span><input className="input" maxLength={64} value={draft.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <div className="row wrap">
              <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Cause</span>
                <select className="input" value={draft.category} onChange={(e) => set({ category: Number(e.target.value) })}>
                  {CATEGORIES.map((c, i) => <option key={c.key} value={i}>{c.label}</option>)}
                </select>
              </label>
              <label className="grid" style={{ gap: 6, flex: 1 }}><span className="note">Location</span><input className="input" value={draft.location} onChange={(e) => set({ location: e.target.value })} /></label>
            </div>
            <label className="grid" style={{ gap: 6 }}><span className="note">Organiser</span><input className="input" value={draft.org} onChange={(e) => set({ org: e.target.value })} /></label>
            <label className="grid" style={{ gap: 6 }}><span className="note">Story</span><textarea className="input" rows={2} value={draft.blurb} onChange={(e) => set({ blurb: e.target.value })} /></label>
            <label className="row"><input type="checkbox" checked={draft.urgent} onChange={(e) => set({ urgent: e.target.checked })} /> Urgent</label>
            <div>
              <span className="note">Budget lines (the AI Auditor will check future invoices against these prices)</span>
              {draft.lines.map((l, i) => (
                <div className="row" key={i} style={{ marginTop: 8 }}>
                  <input className="input" style={{ flex: 3 }} value={l.item} onChange={(e) => setLine(i, { item: e.target.value })} />
                  <input className="input" style={{ flex: 1 }} type="number" value={l.qty} onChange={(e) => setLine(i, { qty: Math.max(1, Number(e.target.value)) })} />
                  <input className="input" style={{ flex: 1 }} type="number" step={0.01} value={l.unit} onChange={(e) => setLine(i, { unit: Math.max(0.01, Number(e.target.value)) })} />
                </div>
              ))}
            </div>
          </div>
          <aside className="card ccard" style={{ position: "sticky", top: 90 }}>
            <div className="ph">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={CATEGORY_PHOTO[draft.category]} alt="" />
              <div className="chips">
                {draft.urgent && <span className="chip urgent">Urgent</span>}
                <span className="chip"><CatGlyph k={CATEGORIES[draft.category].key} /> {CATEGORIES[draft.category].label}</span>
              </div>
            </div>
            <div className="body">
              <h3>{draft.title}</h3>
              <div className="note">{draft.location} · {draft.org}</div>
              <div className="row between"><span className="note">Goal</span><b>{usd(draft.goalUsd)}</b></div>
              <div className="note">Signers: three of WhiteDon's own test keys (2 of 3), on the old rules. AI Auditor attached.</div>
              {opened ? (
                <div className="verdict fair">
                  Open on Solana devnet as test campaign #{opened.meta.id}. <TxLink sig={opened.sig} />{" "}
                  <Link className="x" href={`/campaign/${opened.meta.slug}`}>Open page</Link>
                </div>
              ) : (
                <button className="btn" disabled={busy !== null} onClick={open}>{busy === "open" ? "Opening on chain…" : "Open campaign on Solana"}</button>
              )}
            </div>
          </aside>
        </div>
      )}
    </>
  );
}
