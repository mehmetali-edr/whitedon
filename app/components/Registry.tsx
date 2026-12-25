"use client";
// v6 registries on Solana: independent signers, verified suppliers and delivery witnesses. Anyone
// applies with their own wallet; only the verification desk's key turns an application into a
// verified entry (and can revoke it). Entries made by the sandbox registrar are shown as test entries.
import { useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { cleanName, explorer, regStatus, short, vknValid, type IndependentView, type Registry, type SupplierView, type WitnessView } from "@/lib/chain";
import { refreshChain } from "@/lib/useChain";
import { programError } from "@/lib/errors";
import { applyIndependent, applySupplier, applyWitness, verifyEntry, type RegKind } from "@/lib/v6";

type Entry = IndependentView | SupplierView | WitnessView;
const STATUS_CHIP: Record<ReturnType<typeof regStatus>, [string, string]> = {
  verified: ["ok", "✓ Verified by the desk"],
  sandbox: ["warn", "Sandbox test entry"],
  pending: ["", "Applied · waiting for the desk"],
  revoked: ["bad", "Revoked by the desk"],
};
export function RegChip({ e }: { e: Entry }) {
  const [cls, label] = STATUS_CHIP[regStatus(e)];
  return <span className={`chip ${cls}`}>{label}</span>;
}
const KIND_TITLE: Record<RegKind, string> = { independent: "Independent signers", supplier: "Suppliers", witness: "Delivery witnesses" };

function describe(kind: RegKind, e: Entry) {
  if (kind === "independent") {
    const i = e as IndependentView;
    return { title: cleanName(i.name), sub: i.sandbox ? i.title : `${i.title}${i.firm ? " · " + i.firm : ""} · licence ${i.licence}` };
  }
  if (kind === "supplier") {
    const s = e as SupplierView;
    return { title: cleanName(s.legalName), sub: s.sandbox ? "made-up supplier with a made-up tax number" : `VKN ${s.vkn} · ${s.city}` };
  }
  const w = e as WitnessView;
  return { title: cleanName(w.title), sub: w.sandbox ? "made-up witness" : `${w.institution} · ${w.city}` };
}

/** The public registry, with verify/revoke buttons when the connected wallet is the desk. */
export function RegistryList({ reg, desk }: { reg: Registry; desk?: boolean }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState("");
  async function act(kind: RegKind, e: Entry, active: boolean) {
    setBusy(e.pda);
    setErr("");
    try {
      await verifyEntry(connection, wallet, kind, e.pda, active);
      await refreshChain();
    } catch (x) {
      setErr(programError(x));
    } finally {
      setBusy(null);
    }
  }
  const lists: [RegKind, Entry[]][] = [["independent", reg.independents], ["supplier", reg.suppliers], ["witness", reg.witnesses]];
  return (
    <div className="grid" style={{ gap: 16 }}>
      {err && <div className="verdict hold">{err}</div>}
      {lists.map(([kind, list]) => (
        <div className="card pad grid" style={{ gap: 8 }} key={kind}>
          <h2 style={{ fontSize: 19 }}>{KIND_TITLE[kind]} <span className="note">({list.filter((e) => e.active).length} active)</span></h2>
          {!list.length && <div className="note">No entries yet.</div>}
          {[...list].sort((a, b) => Number(b.active) - Number(a.active) || b.verifiedAt - a.verifiedAt).map((e) => {
            const d = describe(kind, e);
            return (
              <div className="li" key={e.pda} style={{ flexWrap: "wrap", gap: 8 }}>
                <div style={{ minWidth: 0, flex: "1 1 260px" }}>
                  <b>{d.title}</b> <RegChip e={e} />
                  <div className="note">
                    {d.sub} · wallet <a className="x mono" href={explorer("address", e.wallet)} target="_blank" rel="noreferrer">{short(e.wallet)}</a> ·{" "}
                    <a className="x" href={explorer("address", e.pda)} target="_blank" rel="noreferrer">entry on chain ↗</a>
                    {e.verifiedAt > 0 && <> · {e.sandbox ? "test entry since" : "verified"} {new Date(e.verifiedAt * 1000).toLocaleDateString("en-GB")}</>}
                  </div>
                </div>
                {desk && !e.sandbox && (
                  e.active
                    ? <button className="btn danger sm" disabled={!!busy} onClick={() => act(kind, e, false)}>{busy === e.pda ? "Signing…" : "Revoke"}</button>
                    : <button className="btn ok sm" disabled={!!busy} onClick={() => act(kind, e, true)}>{busy === e.pda ? "Signing…" : "Verify"}</button>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Apply with the connected wallet. */
export function ApplyForms({ reg }: { reg: Registry }) {
  const { connection } = useConnection();
  const wallet = useWallet();
  const me = wallet.publicKey?.toBase58();
  const [kind, setKind] = useState<RegKind>("supplier");
  const [f, setF] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string; tx?: string } | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const mine = me && [...reg.independents, ...reg.suppliers, ...reg.witnesses].filter((e) => e.wallet === me);
  const FIELDS: Record<RegKind, [string, string, number][]> = {
    independent: [["name", "Full name", 48], ["title", "Title (e.g. Certified public accountant)", 48], ["firm", "Firm or chamber", 64], ["licence", "Licence or chamber number", 32]],
    supplier: [["legalName", "Legal company name", 64], ["vkn", "Tax number (VKN, 10 digits)", 10], ["city", "City", 32]],
    witness: [["title", "Title (e.g. Village headman, School principal)", 48], ["institution", "Institution", 64], ["city", "City", 32]],
  };
  async function submit() {
    setBusy(true);
    setMsg(null);
    try {
      const tx =
        kind === "independent" ? await applyIndependent(connection, wallet, { name: f.name ?? "", title: f.title ?? "", firm: f.firm ?? "", licence: f.licence ?? "" })
        : kind === "supplier" ? await applySupplier(connection, wallet, { legalName: f.legalName ?? "", vkn: (f.vkn ?? "").trim(), city: f.city ?? "" })
        : await applyWitness(connection, wallet, { title: f.title ?? "", institution: f.institution ?? "", city: f.city ?? "" });
      setMsg({ ok: true, text: "Application signed in your wallet and stored on Solana. The verification desk checks it off line and then verifies it on chain.", tx });
      await refreshChain();
    } catch (e) {
      setMsg({ ok: false, text: programError(e) });
    } finally {
      setBusy(false);
    }
  }
  const vknBad = kind === "supplier" && (f.vkn ?? "").length === 10 && !vknValid(f.vkn ?? "");
  return (
    <div className="card pad grid" style={{ gap: 10 }}>
      <h2 style={{ fontSize: 19 }}>Apply with your wallet</h2>
      <p className="note">
        Your application is signed by your own wallet and stored on Solana; nobody can apply for you. A witness records a title and an institution only:
        no ID number goes on chain. You pay the entry&apos;s rent (about 0.003 devnet SOL).
      </p>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {(["supplier", "independent", "witness"] as RegKind[]).map((k) => (
          <button key={k} className={`btn sm ${kind === k ? "" : "ghost"}`} onClick={() => { setKind(k); setMsg(null); }}>{k === "supplier" ? "I'm a supplier" : k === "independent" ? "I'm an independent signer" : "I'm a delivery witness"}</button>
        ))}
      </div>
      {FIELDS[kind].map(([k, label, max]) => (
        <label key={kind + k} className="grid" style={{ gap: 4 }}>
          <span className="note">{label}</span>
          <input className="input" maxLength={max} value={f[k] ?? ""} onChange={set(k)} inputMode={k === "vkn" ? "numeric" : undefined} />
        </label>
      ))}
      {vknBad && <div className="verdict hold">This VKN fails its checksum: one digit is wrong.</div>}
      <button className="btn" disabled={busy || !me || vknBad} onClick={submit}>{!me ? "Connect a wallet first" : busy ? "Signing…" : "Sign the application"}</button>
      {msg && (
        <div className={`verdict ${msg.ok ? "fair" : "hold"}`}>
          {msg.text} {msg.tx && <a className="x" href={explorer("tx", msg.tx)} target="_blank" rel="noreferrer">See it on Solana ↗</a>}
        </div>
      )}
      {mine && mine.length > 0 && (
        <div className="note">
          Your entries: {mine.map((e) => <span key={e.pda} style={{ marginRight: 8 }}><RegChip e={e} /></span>)}
        </div>
      )}
    </div>
  );
}
