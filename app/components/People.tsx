"use client";
// "Whose zakat?": Me, or someone the donor pays zakat for. Names stay in this browser (lib/people).
import { useEffect, useState } from "react";
import { normalList } from "@/lib/walletZakat";
import { makeBackup, planRestore, restoreWrites } from "@/lib/backup";
import { ME, PEOPLE_KEY, WAKALAH_NOTE, addPerson, emptyPeople, personName, removePerson, type People } from "@/lib/people";

const EVENT = "whitedon-people";
const randomHex = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b.toString(16).padStart(2, "0")).join("");

function read(): People {
  try {
    const p = JSON.parse(localStorage.getItem(PEOPLE_KEY) ?? "null");
    if (p && typeof p.salt === "string" && Array.isArray(p.list)) return { salt: p.salt, list: p.list, active: p.list.some((x: { id: string }) => x.id === p.active) ? p.active : ME };
  } catch {}
  const fresh = emptyPeople(randomHex(16));
  localStorage.setItem(PEOPLE_KEY, JSON.stringify(fresh));
  return fresh;
}

/** The people list, shared by every component on the page (and other tabs). */
export function usePeople(): [People | null, (p: People) => void] {
  const [p, setP] = useState<People | null>(null);
  useEffect(() => {
    setP(read());
    const sync = () => setP(read());
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, []);
  const save = (n: People) => {
    localStorage.setItem(PEOPLE_KEY, JSON.stringify(n));
    setP(n);
    window.dispatchEvent(new Event(EVENT));
  };
  return [p, save];
}

/** Lists every person's saved wallet list, for shared-wallet splits. */
export function allLists(p: People | null, base: string): { person: string; list: { address: string; net: string; share?: number }[] }[] {
  if (!p) return [];
  return [ME, ...p.list.map((x) => x.id)].map((person) => {
    try {
      const s = JSON.parse(localStorage.getItem(person === ME ? base : `${base}:${person}`) ?? "null");
      return { person, list: Array.isArray(s?.list) ? normalList(s.list) : [] };
    } catch {
      return { person, list: [] };
    }
  });
}

export default function PeopleBar() {
  const [p, save] = usePeople();
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  if (!p) return null;
  const add = () => {
    const n = addPerson(p, name, randomHex(8));
    if (n !== p) { save(n); setName(""); setAdding(false); }
  };
  const active = p.active;
  return (
    <section className="card pad grid people-bar" style={{ gap: 8 }} aria-label="Whose zakat">
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <b>Whose zakat?</b>
        {[{ id: ME, name: "Me" }, ...p.list].map((x) => (
          <button key={x.id} className={"btn sm " + (active === x.id ? "" : "ghost")} aria-pressed={active === x.id} onClick={() => save({ ...p, active: x.id })}>{x.name}</button>
        ))}
        {!adding ? (
          <button className="btn ghost sm" onClick={() => setAdding(true)}>+ Add person</button>
        ) : (
          <span className="row" style={{ gap: 6 }}>
            <input className="input" style={{ maxWidth: 180 }} autoFocus placeholder="Name, e.g. Grandmother" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} aria-label="Person's name" />
            <button className="btn sm" onClick={add} disabled={!name.trim()}>Add</button>
            <button className="linkish note" onClick={() => { setAdding(false); setName(""); }}>Cancel</button>
          </span>
        )}
      </div>
      <details className="backup-menu">
        <summary>Backup &amp; restore</summary>
        <BackupRow onRestored={() => save(read())} />
      </details>
      {active !== ME ? (
        <div className="note">
          You are working on <b>{personName(p, active)}</b>&apos;s zakat: their own wallets, assets, nisab and hawl. {WAKALAH_NOTE} The name stays in this browser; Solana and our server only see an anonymous code.{" "}
          <button className="linkish note" onClick={() => { if (!confirm(`Remove ${personName(p, active)} and their saved lists from this browser?`)) return; for (const k of Object.keys(localStorage)) if (k.startsWith("whitedon-") && k.endsWith(":" + active)) localStorage.removeItem(k); save(removePerson(p, active)); }}>Remove {personName(p, active)}</button>
        </div>
      ) : (
        <div className="note">Each profile is saved separately in this browser.</div>
      )}
    </section>
  );
}

/** Download every zakat record of this browser, or bring them back on a new device. */
function BackupRow({ onRestored }: { onRestored: () => void }) {
  const [msg, setMsg] = useState("");
  const all = () => Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k) ?? ""]));
  const download = () => {
    const b = makeBackup(Object.entries(all()));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(b, null, 1)], { type: "application/json" }));
    a.download = `whitedon-zakat-backup-${b.at.slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg("Backup saved. It holds names and amounts: keep it private.");
  };
  const restore = async (f: File) => {
    const raw = await f.text(), cur = all();
    const plan = planRestore(raw, cur);
    if (!plan.ok) return setMsg(plan.error);
    const lines = [
      `Restore the backup from ${new Date(plan.at).toLocaleString()}?`,
      `People: ${plan.people.join(", ")}.`,
      plan.replaces.length ? `${plan.replaces.length} record(s) here will be replaced; a copy of them is kept in this browser.` : "Nothing here is replaced.",
      plan.otherSalt ? "This browser already has its own people, linked to other zakat histories. After the restore it shows the backup's people; the current list is kept in the copy." : "",
    ].filter(Boolean);
    if (!confirm(lines.join("\n\n"))) return;
    for (const [k, v] of restoreWrites(raw, cur)) localStorage.setItem(k, v);
    onRestored();
    setMsg(`Restored: ${plan.people.join(", ")}.`);
  };
  return (
    <div className="row wrap note" style={{ gap: 8 }}>
      <span>Records stay in this browser.</span>
      <button className="linkish note" onClick={download}>Download a backup</button>
      <label className="linkish note" style={{ cursor: "pointer" }}>Restore on this device<input type="file" accept="application/json,.json" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) restore(f); }} /></label>
      {msg && <span>{msg}</span>}
    </div>
  );
}
