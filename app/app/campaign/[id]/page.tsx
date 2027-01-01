"use client";
import { fundTotals } from "@/lib/fundAccounting";
import SimLine from "@/components/SimLine";
import { use, useState } from "react";
import Link from "next/link";
import ZakatPayLink from "@/components/ZakatPayLink";
import { zakatEligible } from "@/lib/zakat";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { CATEGORIES, SIGNER_ROLES, archived, metaBySlug } from "@/lib/catalog";
import { USDC_FAUCET, ended, fundOf, isUsdc, requiredApprovals, short, tokenName, usd } from "@/lib/chain";
import { confirmTx } from "@/lib/chain";
import { EventCard, useDisasters } from "@/components/DisasterAlerts";
import { InvoiceProof } from "@/components/Fingerprint";
import { isPublicId } from "@/lib/publicTotals";
import { isCharityId } from "@/lib/openRules";
import { LastMileSection } from "@/components/LastMile";
import { useChain, refreshChain } from "@/lib/useChain";
import { buildDonateTx, preflight } from "@/lib/donate";
import { programError } from "@/lib/errors";
import { AddrLink, Progress, StatusChip, TxLink, ago } from "@/components/Bits";
import { useTokenBalance } from "@/components/WalletCard";
import { OrgBadge, useCanGive } from "@/components/OrgBadge";
import { InkindSection } from "@/components/Inkind";
import { Deliveries, IndependentPanel, PayeeLabel, RulesBadge } from "@/components/Rules";
import { Glyph } from "@/components/Glyph";
import { FundTag } from "@/components/Bits";
import { photoCounts } from "@/lib/photoRepeat";
import { QUIET_NAME, hidden, useQuiet } from "@/lib/quiet";
import QuietToggle from "@/components/QuietToggle";
import ShareTrack from "@/components/ShareTrack";
import CardPayButton from "@/components/CardPayButton";
import { markQuiet } from "@/lib/quiet";
import { donorLabel, isPartner } from "@/lib/settlement/label";
import PayWays from "@/components/PayWays";

const PRESETS = [10, 25, 50, 100];

export default function CampaignPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const meta = metaBySlug(id);
  const quiet = useQuiet();
  const viewer = useWallet().publicKey?.toBase58();
  const { state, error } = useChain();
  const feed = useDisasters();
  const [allInv, setAllInv] = useState(false);
  // campaigns that charities open are known only once the chain has been read
  if (!meta && !state) return <div className="card pad">{error ? "The campaign data on Solana cannot be loaded right now. Please try again in a minute." : "Loading the campaign from Solana…"} <Link className="x" href="/">Back home</Link></div>;
  if (!meta) return <div className="card pad">Campaign not found. <Link className="x" href="/">Back home</Link></div>;
  const c = state?.campaigns.find((x) => x.id === meta.id);
  const live = feed?.matches.find((m) => m.campaign === meta.id);
  const invoices = state?.invoices.filter((i) => i.campaign === meta.id) ?? [];
  const photos = photoCounts(invoices);
  const donations = state?.donations.filter((d) => d.campaign === meta.id) ?? [];
  const old = archived(meta.id);
  const view = c ?? { raised: 0, goal: meta.goalUsd, spent: 0 };

  return (
    <>
      <section className="c-head">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={meta.photo} alt="" width={619} height={410} fetchPriority="high" />
        <div className="c-text">
          <div className="row wrap">
            {isPublicId(meta.id) && <span className="chip">Sample campaign</span>}
            {isCharityId(meta.id) && state?.registry?.independents.find((i) => i.wallet === c?.rules?.independent)?.sandbox && <span className="chip warn">Test campaign</span>}
            {old && <span className="chip warn">{c?.rules ? "Archive: earlier sample" : "Archive: old rules"}</span>}
            {meta.urgent && <span className="chip urgent">Urgent</span>}
            {c && <RulesBadge c={c} />}
          </div>
          <h1>{meta.title}</h1>
          <div className="c-meta">{CATEGORIES[meta.category].label} · {meta.location} · organised by {meta.org}</div>
          <div><FundTag meta={meta} inline /></div>
          <OrgBadge name={meta.org} />
        </div>
      </section>

      <div className="c-grid">
        <div className="grid">
          {old && <div className="verdict wait">{c?.rules ? <>This is an earlier sample of this campaign on the new rules. Its invoice was paid to the test food supplier, so it was rebuilt with a fitting test supplier. It takes no new gifts; gifts and receipts made here stay as they are. <Link className="x" href={`/campaign/${old.now}`}>See the current sample →</Link></> : <>This is a sample campaign from the first version of WhiteDon, on the old rules; WhiteDon&apos;s own test keys signed every step. It takes no new gifts. <Link className="x" href={`/campaign/${old.now}`}>See the campaign on the new rules →</Link></>}</div>}
          {live && <EventCard m={live} />}
          <div className="card pad grid" style={{ gap: 16 }}>
            <p style={{ margin: 0, fontSize: 16 }}>{meta.blurb}</p>
            <Progress c={view} />
            <div className="row wrap" style={{ gap: 28 }}>
              <div className="stat"><b>{usd(view.raised)}</b><span>test dollars raised</span></div>
              <div className="stat"><b>{usd(view.spent)}</b><span>paid to suppliers</span></div>
              <div className="stat"><b>{usd(c ? fundOf(c).vault : 0)}</b><span>in the vault{c && fundOf(c).refunded ? ` (${usd(fundOf(c).refunded)} refunded)` : ""}</span></div>
              <div className="stat"><b>{donations.length}</b><span>donations</span></div>
            </div>
            {c?.sim && c.sim.raised > 0 && <SimLine f={fundTotals(c, donations)} />}
            {c?.ext && (
              <div className="row wrap" style={{ gap: 8 }}>
                {ended(c) ? (
                  <span className="chip bad">{c.ext.closed ? "Closed" : "Deadline passed"}: general gifts can be taken back ({usd(c.ext.refunded, 2)} returned); unused zakat stays held</span>
                ) : (
                  <>
                    {c.ext.deadline > 0 && <span className="chip" title="After the deadline nothing more is paid out. General gifts are refundable. Unused zakat stays held; releasing it is not built yet.">Deadline {new Date(c.ext.deadline * 1000).toLocaleDateString()}</span>}
                    {c.ext.fastCap > 0 && <span className="chip warn" title="One signer may pay a small invoice at once; the AI Auditor reviews it afterwards"><Glyph name="bolt" size={13} /> Disaster fast path: up to {usd(c.ext.fastCap)} an invoice, {usd(c.ext.fastDailyCap)} a day</span>}
                    {c.ext.auditTimeout < 48 * 3600 && <span className="chip" title="If the AI Auditor does not answer in time, the invoice needs every signer">Auditor timeout {Math.round(c.ext.auditTimeout / 60)} min</span>}
                  </>
                )}
              </div>
            )}
          </div>

          {!old && <InkindSection campaign={meta.id} />}

          <div className="card pad">
            <div className="row between" style={{ marginBottom: 6 }}>
              <h2 style={{ fontSize: 19 }}>Where the money went</h2>
              <Link href="/review" className="btn ghost sm">Review invoices</Link>
            </div>
            <p className="note" style={{ marginTop: 0 }}>Every payout is an invoice on chain: AI risk score, signer approvals and the payment transaction.</p>
            {invoices.length === 0 && <div className="note">No invoices yet.</div>}
            {(allInv ? invoices : invoices.slice(0, 6)).map((inv) => (
              <div className="li" key={inv.pda}>
                <div>
                  <b>{inv.description}</b>
                  <div className="note">
                    {usd(inv.amount)} · <PayeeLabel payee={inv.payee} reg={state?.registry} />
                    {inv.audited && <> · AI risk {inv.aiScore}/100</>} · {ago(inv.time)}
                  </div>
                  <InvoiceProof inv={inv} />
                  <Deliveries inv={inv} reg={state?.registry} photos={photos} />
                </div>
                <StatusChip inv={inv} required={c ? requiredApprovals(c, inv) : undefined} />
              </div>
            ))}
            {invoices.length > 6 && <button className="btn ghost sm" style={{ justifySelf: "start" }} onClick={() => setAllInv(!allInv)}>{allInv ? "Show fewer" : `Show all ${invoices.length} invoices`}</button>}
          </div>

          {c && (
            <div className="card pad grid" style={{ gap: 10 }}>
              <h2 style={{ fontSize: 19 }}>Who controls the vault</h2>
              <div className="note">
                No single person can move funds. Payouts need {c.threshold} of {c.signers.length} signers, or all {c.signers.length} when the AI Auditor holds an invoice. Any signer can veto.
                {c.rules ? " Under the new rules, the independent signer must be one of them." : " This campaign runs on the legacy rules (made before the registry)."}
                {isPublicId(meta.id) && " In this sample WhiteDon plays all three signers itself, with separate test keys. In a real campaign they are three different people."}
              </div>
              <IndependentPanel c={c} reg={state?.registry} />
              {c.signers.map((s, i) => (
                <div className="row between" key={s}>
                  <span>{c.rules?.independent === s ? "Independent signer" : isCharityId(c.id) ? `Signer ${i + 1}, chosen by the organization` : SIGNER_ROLES[i] ?? `Signer ${i + 1}`}</span>
                  <AddrLink addr={s}>{short(s)}</AddrLink>
                </div>
              ))}
              <div className="row between"><span>AI Auditor key (can hold, cannot pay)</span><AddrLink addr={c.auditor}>{short(c.auditor)}</AddrLink></div>
              <div className="row between"><span>Vault</span><AddrLink addr={c.vault}>{short(c.vault)}</AddrLink></div>
            </div>
          )}
          <LastMileSection campaign={meta.id} />
        </div>

        <aside className="stack" style={{ position: "sticky", top: 90 }}>
          {!old && <DonateBox campaignId={meta.id} title={meta.title} org={meta.org} slug={meta.slug} mint={c?.mint} over={!!c && ended(c)} zakatOk={zakatEligible(meta.category)} />}
          <div className="card pad">
            <h3 style={{ fontSize: 16, marginBottom: 6 }}>Recent donors</h3>
            {donations.slice(0, 6).map((d) => (
              <div className="li" key={d.pda}>
                {hidden(quiet, d, viewer) ? <><span>{QUIET_NAME}</span><span className="note">amount not shown</span></> : <><span className={isPartner(d.donor) ? "" : "mono"}>{donorLabel(d.donor)}</span><b>{usd(d.amount)}</b></>}
              </div>
            ))}
            {donations.length === 0 && <div className="note">{old ? "No gifts." : "Be the first."}</div>}
          </div>
        </aside>
      </div>
    </>
  );
}

function DonateBox({ campaignId, title, org, slug, mint, over, zakatOk }: { campaignId: number; title: string; org: string; slug: string; mint?: string; over?: boolean; zakatOk?: boolean }) {
  const usdc = isUsdc(mint);
  const verified = useCanGive(org);
  const { connection } = useConnection();
  const { publicKey, sendTransaction, signMessage } = useWallet();
  const { setVisible } = useWalletModal();
  const { bal, refresh } = useTokenBalance(mint);
  const [amount, setAmount] = useState(25);
  const [quiet, setQuiet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string; sig?: string } | null>(null);

  async function donate() {
    if (!publicKey) return setVisible(true);
    setBusy(true);
    setResult(null);
    try {
      const tx = await buildDonateTx(connection, publicKey, [{ campaignId, amount }]);
      const problem = await preflight(connection, tx, publicKey, amount);
      if (problem) return setResult({ ok: false, text: problem.reason + (problem.faucet && !problem.usdc ? " Use “Get test dollars” below." : "") });
      const sig = await sendTransaction(tx, connection);
      await confirmTx(connection, sig);
      let note = "";
      if (quiet) {
        try {
          if (!signMessage) throw new Error("this wallet cannot sign messages");
          await markQuiet(sig, publicKey.toBase58(), signMessage);
          note = " Given quietly: WhiteDon will not show your wallet or the amount (it stays public on Solana).";
        } catch (e) {
          note = ` The gift is made, but it could not be marked as quiet: ${(e as Error).message}`;
        }
      }
      setResult({ ok: true, text: `Thank you! ${usd(amount)} is now in the vault for ${title}.${note}`, sig });
      refresh();
      refreshChain();
    } catch (e) {
      setResult({ ok: false, text: programError(e) });
    } finally {
      setBusy(false);
    }
  }

  async function faucet() {
    if (!publicKey) return;
    setBusy(true);
    const r = await fetch("/api/faucet", { method: "POST", body: JSON.stringify({ wallet: publicKey.toBase58() }) });
    const j = await r.json();
    setBusy(false);
    setResult(r.ok ? { ok: true, text: "Added 500 test dollars to your wallet.", sig: j.sig } : { ok: false, text: j.error });
    refresh();
  }

  const low = publicKey && bal !== null && bal < amount;
  return (
    <div className="card pad grid" style={{ gap: 14 }}>
      <h3 style={{ fontSize: 18 }}>Give sadaqah</h3>
      {zakatOk && !over && verified !== false && <div className="grid" style={{gap:8}}>
        <ZakatPayLink className="btn ghost" slug={slug} cents={Math.round(amount * 100)}>Give zakat to this campaign</ZakatPayLink>
        <span className="note">The form below is for voluntary sadaqah.</span></div>}
      <div className="amounts">
        {PRESETS.map((p) => (
          <button key={p} className={amount === p ? "on" : ""} onClick={() => setAmount(p)}>${p}</button>
        ))}
      </div>
      <input className="input" type="number" min={1} value={amount} onChange={(e) => setAmount(Math.max(1, Number(e.target.value)))} aria-label="Custom amount in dollars" />
      {verified === false && <div className="verdict hold">{org} is not verified yet, so this campaign takes no donations. <Link className="x" href="/org/desk">Verification desk →</Link></div>}
      {over && <div className="verdict hold">This campaign has ended, so it takes no more gifts. General gifts can be taken back on <Link className="x" href="/impact">My giving</Link>. Unused zakat stays held; releasing it is not built yet.</div>}
      <QuietToggle on={quiet} set={setQuiet} />
      <button className="btn" onClick={donate} disabled={busy || !!low || verified === false || over}>
        {busy ? "Waiting for wallet…" : publicKey ? `Give ${usd(amount)} as sadaqah` : "Connect wallet to give"}
      </button>
      {!over && verified !== false && <CardPayButton purpose="sadaqah" from="campaign" slug={slug} usdCents={Math.round(amount * 100)} label="Give by card or Aani instead" />}
      {publicKey && (
        <div className="row between note">
          <span>Balance: {bal === null ? "…" : usd(bal, 2)} {tokenName(mint)}</span>
          {usdc ? (
            <a className="btn ghost sm" href={USDC_FAUCET} target="_blank" rel="noreferrer">Get test USDC ↗</a>
          ) : (
            <button className="btn ghost sm" onClick={faucet} disabled={busy}>Get test dollars</button>
          )}
        </div>
      )}
      {low && (
        <div className="note" style={{ color: "var(--warn)" }}>
          {usdc ? "Not enough devnet USDC. Get free test USDC from Circle's faucet (choose Solana Devnet), then come back." : "Not enough test dollars. Use “Get test dollars” first."}
        </div>
      )}
      {result && (
        <div className={`verdict ${result.ok ? "fair" : "hold"}`}>
          {result.text} {result.sig && <TxLink sig={result.sig} />}
          {result.ok && result.sig && result.text.startsWith("Thank") && <> · <Link className="x" href={"/track/" + result.sig}>Track this donation →</Link></>}
          {result.ok && result.sig && result.text.startsWith("Thank") && !quiet && <div style={{ marginTop: 10 }}><ShareTrack path={result.sig} title={title} quiet={false} giver /></div>}
        </div>
      )}
      <Link className="note x" href={`/give/${slug}`}><Glyph name="phone" size={14} /> Give from your phone (general giving, not zakat): Solana Pay QR or Blink →</Link>
      {!over && verified !== false && <PayWays here="wallet" slug={slug} />}
      <div className="note">
        {usdc
          ? "This campaign takes Circle's USDC on Solana devnet (test USDC, no real value). Your donation receipt is public on Solana."
          : "Devnet only: this campaign holds tUSD, WhiteDon's own test token with no real value. Your donation receipt is public on Solana."}
      </div>
    </div>
  );
}
