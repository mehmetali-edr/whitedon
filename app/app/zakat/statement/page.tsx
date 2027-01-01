"use client";
import { CURRENCIES, money, snapOf, type Currency, type FxTable } from "@/lib/currency";
import { useFx } from "@/lib/useFx";
// Yearly zakat statement, per person: every zakat given in a calendar year from this wallet, for Me or
// for someone the donor pays for (wakalah), with each gift's campaign, asnaf and receipts on Solana.
// "Save as PDF" prints the page; the person's name comes only from this browser at that moment.
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { explorer, short, usd, type DonationView } from "@/lib/chain";
import { useChain } from "@/lib/useChain";
import { useSession } from "@/lib/useSession";
import { metaById } from "@/lib/catalog";
import { asnafLong, asnafOf, ELIGIBILITY_NOTE } from "@/lib/zakat";
import { ME, WAKALAH_NOTE, personHash, personName } from "@/lib/people";
import PeopleBar, { usePeople } from "@/components/People";
import { guestRows, statementRows, statementTotals, unclaimedZakat, type DirectClass, type StatementRow } from "@/lib/statement";
import type { GuestMatch } from "@/lib/zakatLink";
import type { ZakatReceipt } from "@/lib/hawl";

const NAME_KEY = "whitedon-statement-name";
/** what each row was given for, as the giver chose it (R02) */
const LINK_LABEL = { period: "counted toward a zakat period", separate: "separate payment, no period", "separate-other": "separate payment made for them", correction: "correction" } as const;

export default function StatementPage() {
  const { publicKey } = useWallet();
  const { setVisible } = useWalletModal();
  const { state } = useChain();
  const [people] = usePeople();
  const person = people?.active ?? ME;
  const fx = useFx();
  const [receipts, setReceipts] = useState<ZakatReceipt[] | null>(null);
  const [otherReceipts, setOther] = useState<ZakatReceipt[]>([]);
  // practice statement only: guest AED test payments counted toward the practice period
  const [guest, setGuest] = useState<GuestMatch[]>([]);
  // what the server found in the transactions of zakat gifts no receipt names (null = not checked)
  const [classes, setClasses] = useState<Record<string, DirectClass> | null>(null);
  const [year, setYear] = useState(new Date().getFullYear());
  const [signError, setSignError] = useState(false);
  const [giver, setGiver] = useState("");
  useEffect(() => { setGiver(localStorage.getItem(NAME_KEY) ?? ""); }, []);
  const w = publicKey?.toBase58() ?? "";
  const sess = useSession(); // receipts are private: only the signed-in owner reads them
  // demo mode (switched on in the zakat wallet): the separate demo period's receipts, labelled demo
  const [demoMode, setDemoMode] = useState(false);
  useEffect(() => { setDemoMode(sessionStorage.getItem("whitedon-zakat-demo") === "1"); }, []);

  useEffect(() => {
    if (!w || !people || !sess.active) return setReceipts(null);
    let live = true;
    (async () => {
      // a failed read is null, never an empty list: the statement then holds everything for review
      const read = async (q: string) => {
        const r = await fetch("/api/zakat?wallet=" + w + q, { cache: "no-store" }).catch(() => null);
        if (!r?.ok) return null;
        return ((await r.json().catch(() => null))?.receipts ?? null) as ZakatReceipt[] | null;
      };
      const get = async (id: string) => {
        const ph = await personHash(people.salt, id);
        return read(ph ? "&person=" + ph : "");
      };
      if (demoMode) {
        const j = await fetch("/api/zakat?wallet=" + w + "&person=demo", { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        if (live) { setReceipts(j?.receipts ?? []); setGuest(j?.guest?.matches ?? []); setOther([]); setClasses({}); }
        return;
      }
      setGuest([]);
      const mine = await get(person);
      // for Me: what was paid for others, and in the demo period, from this wallet is not mine
      const lists = person === ME ? await Promise.all([...people.list.map((x) => get(x.id)), read("&person=demo")]) : [];
      const others: ZakatReceipt[] = lists.flatMap((x) => x ?? []);
      if (!live) return;
      setReceipts(mine ?? []); setOther(others);
      if (person !== ME) return setClasses({});
      // a missing list means some gifts may be someone else's or demo: nothing is counted unchecked
      if (!mine || lists.some((x) => x === null)) return setClasses(null);
      const open = unclaimedZakat(state?.donations ?? [], w, [...mine, ...others]);
      if (!open.length) return setClasses({});
      const c = await fetch("/api/zakat?wallet=" + w + "&classify=" + open.join(","), { cache: "no-store" }).then((x) => (x.ok ? x.json() : null)).catch(() => null);
      if (live) setClasses(c?.classes ?? null);
    })();
    return () => { live = false; };
  }, [w, people, person, sess.active, demoMode, state]);

  // Zakat gifts this wallet made straight on campaign pages count for Me (not for someone else).
  // this wallet's donation records; zakat gifts made on campaign pages count for Me only
  const mine: DonationView[] = useMemo(() => (state ? state.donations.filter((d) => d.donor === w) : []), [state, w]);
  const rows = useMemo(() => [...statementRows(receipts ?? [], demoMode ? [] : mine, w, otherReceipts, person === ME, classes, demoMode ? "demo" : "personal"), ...(demoMode ? guestRows(guest) : [])].sort((a, b) => b.at - a.at), [receipts, mine, w, otherReceipts, person, demoMode, classes, guest]);
  const years = [...new Set([new Date().getFullYear(), ...rows.map((r) => r.year)])].sort((a, b) => b - a);
  const shown = rows.filter((r) => r.year === year);
  const tot = statementTotals(shown);
  const name = personName(people, person);
  const forOther = person !== ME;

  return (
    <div className="z-calc annual">
      {demoMode
        ? <div className="verdict fair" style={{ marginBottom: 12 }}><b>Demo statement</b>: only the payments of your demo period (test dollars, no real value). Turn demo mode off in the zakat wallet to see your real statement.</div>
        : <div className="no-print"><PeopleBar /></div>}
      <section className="card pad grid statement" style={{ gap: 12 }}>
        <div className="row between wrap" style={{ gap: 12 }}>
          <div>
            <span className="note">Annual statement</span>
            <h1 style={{ fontSize: 28 }}>{demoMode ? "DEMO · " : ""}{forOther ? `Zakat of ${name} for ${year}` : `My zakat for ${year}`}</h1>
            <div className="note">
              {forOther ? <>Given on their behalf by {giver || (w ? short(w) : "this wallet")}{w && giver ? ` (wallet ${short(w)})` : ""}, with their permission and intention.</> : w ? <>Wallet {short(w)}{giver ? ` · ${giver}` : ""}.</> : null} Solana devnet demo: test money, no real value.
            </div>
          </div>
          <div className="statement-tools no-print">
            <select className="input" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Year">
              {years.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <select className="input" style={{ maxWidth: 110 }} value={fx.currency} onChange={(e) => fx.choose(e.target.value as Currency)} aria-label="Also show in">{CURRENCIES.map((x) => <option key={x}>{x}</option>)}</select>
            <button className="btn" onClick={() => window.print()} disabled={!w || !sess.active || receipts === null}>Save as PDF</button>
          </div>
        </div>

        {!w || !sess.active ? (
          <div className="statement-empty no-print">
            <h2>View private receipts</h2>
            <p className="note">{!w ? "Connect the wallet you used to give zakat." : "Sign in to access this wallet’s records."}</p>
            <button className="btn" onClick={() => {
              if (!w) return setVisible(true);
              setSignError(false);
              sess.signIn().catch(() => setSignError(true));
            }}>{w ? "Sign in" : "Connect wallet"}</button>
            {w && signError && <p role="alert">Sign-in failed. Check your wallet and try again.</p>}
          </div>
        ) : receipts === null ? (
          <div className="note">Reading your receipts…</div>
        ) : shown.length === 0 ? (
          <div className="note">No zakat {forOther ? `for ${name} ` : ""}from this wallet in {year} yet. <Link className="x no-print" href="/zakat/wallet">Zakat wallet →</Link></div>
        ) : (
          <>
            <div className="kpis">
              <div><span className="note">Verified on Solana in {year}</span><b>{usd(tot.verified, 2)}</b></div>
              {tot.declared > 0 && <div><span className="note">Declared (paid outside WhiteDon)</span><b>{usd(tot.declared, 2)}</b></div>}
              {tot.refunded > 0 && <div><span className="note">Refunded to you</span><b>−{usd(tot.refunded, 2)}</b></div>}
              <div><span className="note">Total given</span><b>{usd(tot.net, 2)}</b>{fx.currency !== "USD" && <span className="note">totals stay in dollars; each row shows its own day&apos;s rate</span>}</div>
              {tot.review > 0 && <div><span className="note">Needs review (not in the total)</span><b>{usd(tot.review, 2)}</b></div>}
            </div>
            <div className="receipt-table"><table className="table">
              <thead><tr><th>Date</th><th>Campaign and who it can reach (asnaf)</th><th style={{ textAlign: "right" }}>Zakat</th><th className="no-print">Proof</th></tr></thead>
              <tbody>
                {shown.map((r: StatementRow, i) => {
                  const m = metaById(r.campaign);
                  return (
                    <tr key={i}>
                      <td>{new Date(r.at * 1000).toLocaleDateString("en-GB")}</td>
                      <td>
                        <b>{r.campaign === 0 ? "Paid outside WhiteDon" : m?.title ?? `Campaign ${r.campaign}`}</b>
                        <div className="note">{m && asnafOf(m).length ? asnafLong(asnafOf(m)) : "zakat-category campaign"}{r.via === "declared" ? "" : r.via === "guest" ? "" : r.via === "wallet" ? " · through the zakat wallet, niyyah recorded" : " · given on the campaign page as zakat"}{r.link ? ` · ${LINK_LABEL[r.link]}${r.link === "separate-other" ? ` (${name})` : ""}` : ""} · <b>{r.status === "verified" ? "verified" : r.status === "declared" ? "declared" : r.status === "demo" ? "demo, not counted" : r.status === "pending" ? "pending reconciliation" : "needs review"}</b>{r.note ? ` · ${r.note}` : ""}{r.refunded ? ` · refunded ${usd(r.refunded, 2)}` : ""}{r.year && r.receiptYear ? ` · receipt ${r.receiptYear}` : ""}</div>
                      </td>
                      <td style={{ textAlign: "right" }}>{usd(r.amount, 2)}{fx.currency !== "USD" && <div className="note">{r.fx && snapOf(r.fx as FxTable, fx.currency) ? `≈ ${money(r.amount, snapOf(r.fx as FxTable, fx.currency))} (rate of ${r.fx.date})` : "no rate stored then"}</div>}</td>
                      <td className="no-print">
                        {r.track && <Link className="x" href={r.track}>Follow it</Link>}{r.track && r.tx ? " · " : ""}
                        {r.tx && <a className="x" href={explorer("tx", r.tx)} target="_blank" rel="noreferrer">Solana ↗</a>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
            <div className="print-only note">Proof: every gift is a public record on Solana devnet. Follow each one at whitedon.vercel.app/track with this wallet.</div>
          </>
        )}
        {w && sess.active && <><div className="note">{forOther ? WAKALAH_NOTE + " " : ""}{ELIGIBILITY_NOTE} An estimate and a record of what was given, not a tax document.</div>
        <label className="row wrap no-print" style={{ gap: 8 }}>
          <span className="note">Name on PDF (optional, saved locally)</span>
          <input className="input" style={{ maxWidth: 220 }} value={giver} onChange={(e) => { setGiver(e.target.value.slice(0, 60)); localStorage.setItem(NAME_KEY, e.target.value.slice(0, 60)); }} aria-label="Your name" />
        </label></>}
        {(!w || !sess.active) && <p className="note">For personal records only. This is not a tax document.</p>}
      </section>
    </div>
  );
}
