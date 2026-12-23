"use client";
// Live disaster feed (USGS + GDACS, matched to campaign regions on the server).
import { useEffect, useState } from "react";
import Link from "next/link";
import { metaById } from "@/lib/catalog";
import type { DisasterEvent, DisasterFeed, DisasterMatch } from "@/lib/disasters";
import { Glyph, type GlyphName } from "./Glyph";

let cache: DisasterFeed | null = null;
let loading: Promise<DisasterFeed | null> | null = null;
export function useDisasters() {
  const [f, setF] = useState<DisasterFeed | null>(cache);
  useEffect(() => {
    if (cache) return;
    loading ??= fetch("/api/disasters").then((r) => (r.ok ? r.json() : null)).catch(() => null);
    loading.then((j) => { cache = j; setF(j); });
  }, []);
  return f;
}

const ICON: Record<DisasterEvent["kind"], GlyphName> = { earthquake: "wave", flood: "water", cyclone: "cyclone", other: "alert" };
const when = (ms: number) => {
  const h = Math.round((Date.now() - ms) / 3_600_000);
  return h < 1 ? "just now" : h < 48 ? `${h} h ago` : `${Math.round(h / 24)} days ago`;
};

export function EventCard({ m, compact }: { m: DisasterMatch; compact?: boolean }) {
  const meta = metaById(m.campaign);
  const e = m.event;
  return (
    <div className={`disaster-card ${e.level}`}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <span className="row" style={{ gap: 8 }}>
          <span className="disaster-ico" aria-hidden><Glyph name={ICON[e.kind]} size={16} /></span>
          <b>{e.title}</b>
        </span>
        <span className={`chip ${e.level === "red" ? "bad" : e.level === "orange" ? "warn" : ""}`}>{e.level === "green" ? "Reported" : `${e.level[0].toUpperCase()}${e.level.slice(1)} alert`}</span>
      </div>
      <div className="note">
        {m.km} km from {m.city} · {when(e.at)} · source <a className="x" href={e.url} target="_blank" rel="noreferrer">{e.source} ↗</a>
        {" · "}pre-disaster price baseline started for {m.city}
      </div>
      {!compact && meta && (
        <div className="row between wrap" style={{ gap: 8 }}>
          <span>Raising in this area: <b>{meta.title}</b></span>
          <Link className="btn sm" href={`/campaign/${meta.slug}`}>Give to this campaign →</Link>
        </div>
      )}
    </div>
  );
}

export default function DisasterAlerts() {
  const f = useDisasters();
  const [all, setAll] = useState(false);
  if (!f) return null;
  return (
    <section className="card pad grid disaster-feed" style={{ gap: 10 }}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <h2 style={{ fontSize: 19 }}><span className="pulse" /> Live disaster feed</h2>
        <span className="note">USGS earthquakes (M5+) and GDACS alerts · updated {when(f.fetchedAt)}</span>
      </div>
      {f.matches.length === 0 && <div className="note">No current disaster reaches a campaign region. Recent events worldwide are listed below.</div>}
      {f.matches.filter((m, i, a) => a.findIndex((x) => x.event.id === m.event.id) === i).slice(0, 3).map((m) => <EventCard key={m.event.id + m.campaign} m={m} />)}
      <button className="linkish note" style={{ justifySelf: "start" }} onClick={() => setAll(!all)}>{all ? "Hide" : "Show"} the latest {Math.min(8, f.events.length)} events worldwide</button>
      {all && f.events.slice(0, 8).map((e) => (
        <div className="li" key={e.id}>
          <div>
            <Glyph name={ICON[e.kind]} size={14} /> {e.title}
            <div className="note">{when(e.at)} · <a className="x" href={e.url} target="_blank" rel="noreferrer">{e.source} ↗</a></div>
          </div>
          <span className={`chip ${e.level === "red" ? "bad" : e.level === "orange" ? "warn" : ""}`}>{e.level}</span>
        </div>
      ))}
      {f.errors.length > 0 && <div className="note">Feed note: {f.errors.join("; ")}</div>}
    </section>
  );
}
