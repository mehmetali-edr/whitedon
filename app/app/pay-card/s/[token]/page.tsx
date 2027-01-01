// B3: a shared receipt. It shows one finished test payment without its private tracking id, owner
// controls or the link to a vault gift. The message preview names it only if the owner agreed.
import type { Metadata } from "next";
import Link from "next/link";
import { paymentsEnabled, readShare } from "@/lib/payments/server";
import { filsText, methodName, methodOf } from "@/lib/payments/model";
import { previewText, publicRef, vaultLine } from "@/lib/payments/share";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const s = paymentsEnabled() ? await readShare(token) : null;
  if (!s) return { title: "WhiteDon", robots: { index: false } };
  const t = previewText({ title: s.payment.terms.title, amount: filsText(s.payment.terms.amountFils), purpose: s.payment.terms.purpose }, s.share.previewConsent);
  return { title: t.title, description: t.description, robots: { index: false }, openGraph: { title: t.title, description: t.description } };
}

const when = (s: number) => new Date(s * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

export default async function SharedReceipt({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const s = paymentsEnabled() ? await readShare(token) : null;
  if (!s) return (
    <div className="card pad grid" style={{ gap: 10, maxWidth: 560, margin: "40px auto" }}>
      <b>This link does not work</b>
      <div className="note">It was revoked by the person who shared it, or it is not a WhiteDon share link.</div>
      <Link className="btn ghost" href="/">WhiteDon</Link>
    </div>
  );
  const r = s.payment, t = r.terms;
  const ref = publicRef(r.receiptNo);
  return (
    <div className="card pad grid" style={{ gap: 10, maxWidth: 620, margin: "40px auto" }}>
      <div className="row between"><h1 style={{ fontSize: 24 }}>{t.purpose === "zakat" ? "Zakat" : "Sadaqah"} for “{t.title}”</h1></div>
      <div className="note">Test payment · Solana devnet</div>
      <div className="note">{filsText(t.amountFils)} by {methodName(methodOf(t))} to {t.recipient} (sample){r.paidAt ? `, ${when(r.paidAt)}` : ""}. {vaultLine(t.mode, s.settlement)}</div>
      <div className="note">State: {r.state.replace("_", " ")}{ref ? ` · public reference ${ref}` : ""}</div>
      <ol className="note" style={{ paddingLeft: 18, margin: 0 }}>
        <li>Paid: {r.paidAt ? "yes" : "not yet"}</li>
        <li>Settled to the charity: {r.settled ? r.settled.evidence : s.settlement === "verified" ? "test settlement by the partner" : "waiting"}</li>
        <li>Allocated to the campaign: {r.allocated ? r.allocated.evidence : s.settlement === "verified" ? "in the campaign vault" : "waiting"}</li>
        <li>Delivered: {r.delivered ? r.delivered.evidence : "waiting"}</li>
      </ol>
      <div className="note">Shared by the person who paid. It shows no wallet, contact or other gifts. A zakat amount can hint at the giver&apos;s wealth. This is a test payment record, not the charity&apos;s official receipt.</div>
      <Link className="btn ghost" href={`/campaign/${t.slug}`}>See the campaign</Link>
    </div>
  );
}
