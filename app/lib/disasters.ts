// Live disaster feed: USGS earthquakes (M4.5+, past week) and GDACS alerts (earthquakes, floods,
// cyclones; orange and red), both free and keyless. When a verified charity runs
// a real campaign in a region an event reaches, that campaign gets a sourced event card and a
// pre-disaster price baseline. Sample campaigns are in made-up places and are never matched: a real
// disaster must not ask for money for a made-up campaign. Cached for 30 min.
import "server-only";
import { CAMPAIGNS, type CampaignMeta } from "./catalog";
import { DISASTERS } from "./priceRules";
import { loadRegistry } from "./server";
import { listOrgs } from "./orgs";
import { store } from "./store";

export type DisasterEvent = {
  id: string;
  source: "USGS" | "GDACS";
  kind: "earthquake" | "flood" | "cyclone" | "other";
  title: string;
  /** Alert level from GDACS, or a level derived from the magnitude for USGS. */
  level: "green" | "orange" | "red";
  magnitude?: number;
  lat: number;
  lon: number;
  /** ms */
  at: number;
  url: string;
};
export type DisasterMatch = { event: DisasterEvent; campaign: number; city: string; km: number };
export type DisasterFeed = { events: DisasterEvent[]; matches: DisasterMatch[]; fetchedAt: number; errors: string[] };

/** Campaign cities (lat, lon). New campaign cities fall back to no match until added here. */
export const CITIES: Record<string, [number, number]> = {
  Malatya: [38.355, 38.309], Kars: [40.601, 43.097], Konya: [37.871, 32.485], Ankara: [39.933, 32.86],
  "Muğla": [37.215, 28.363], Rize: [41.025, 40.517], "Diyarbakır": [37.914, 40.23], Hatay: [36.202, 36.16],
  "Kahramanmaraş": [37.575, 36.937], Van: [38.494, 43.38], Izmir: [38.423, 27.143], Istanbul: [41.008, 28.978],
};
const USGS = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_week.geojson";
const GDACS = "https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH?eventlist=EQ;TC;FL&alertlevel=Orange;Red";
const TTL = 30 * 60_000;

export function km(a: [number, number], b: [number, number]) {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b[0] - a[0]), dLon = r(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLon / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)));
}

/** How far an event reaches: bigger quakes and higher alerts matter further away. */
export function reachKm(e: DisasterEvent) {
  if (e.kind === "earthquake") return Math.min(450, 120 + Math.max(0, (e.magnitude ?? 5) - 5) * 140);
  return e.level === "red" ? 500 : 350;
}

async function get(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(9000), headers: { accept: "application/json" }, cache: "no-store" });
  if (!r.ok) throw new Error(`${new URL(url).host} ${r.status}`);
  return r.json();
}

async function usgs(): Promise<DisasterEvent[]> {
  const j = await get(USGS);
  return (j.features ?? [])
    .filter((f: any) => (f.properties?.mag ?? 0) >= 5) // eslint-disable-line @typescript-eslint/no-explicit-any
    .map((f: any): DisasterEvent => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
      id: "usgs-" + f.id,
      source: "USGS",
      kind: "earthquake",
      title: `M${f.properties.mag.toFixed(1)} earthquake, ${f.properties.place}`,
      level: f.properties.alert === "red" ? "red" : f.properties.alert === "orange" || f.properties.mag >= 6.5 ? "orange" : "green",
      magnitude: f.properties.mag,
      lat: f.geometry.coordinates[1],
      lon: f.geometry.coordinates[0],
      at: f.properties.time,
      url: f.properties.url,
    }));
}

async function gdacs(): Promise<DisasterEvent[]> {
  const j = await get(GDACS);
  const kinds: Record<string, DisasterEvent["kind"]> = { EQ: "earthquake", FL: "flood", TC: "cyclone" };
  return (j.features ?? []).map((f: any): DisasterEvent => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const p = f.properties ?? {};
    const mag = typeof p.severitydata?.severity === "number" && p.eventtype === "EQ" ? p.severitydata.severity : undefined;
    return {
      id: `gdacs-${p.eventtype}-${p.eventid}`,
      source: "GDACS",
      kind: kinds[p.eventtype] ?? "other",
      title: String(p.htmldescription || p.name || "GDACS alert").replace(/<[^>]*>/g, ""),
      level: String(p.alertlevel).toLowerCase() === "red" ? "red" : "orange",
      magnitude: mag,
      lat: f.geometry?.coordinates?.[1],
      lon: f.geometry?.coordinates?.[0],
      at: Date.parse(p.fromdate ?? p.datemodified ?? "") || Date.now(),
      url: p.url?.report ?? "https://www.gdacs.org/",
    };
  }).filter((e: DisasterEvent) => Number.isFinite(e.lat) && Number.isFinite(e.lon) && Date.now() - e.at < 21 * 86_400_000);
}

export function matchEvents(events: DisasterEvent[], metas: CampaignMeta[]): DisasterMatch[] {
  const out: DisasterMatch[] = [];
  for (const m of metas) {
    const city = m.location.split(",")[0].trim();
    const at = CITIES[city];
    if (!at) continue;
    for (const e of events) {
      const d = km(at, [e.lat, e.lon]);
      if (d <= reachKm(e)) out.push({ event: e, campaign: m.id, city, km: d });
    }
  }
  // Most severe first, then urgent campaigns (the ones raising for this kind of need), then nearest; one card per campaign.
  const urgent = new Set(metas.filter((m) => m.urgent).map((m) => m.id));
  const rank = (x: DisasterMatch) => (x.event.level === "red" ? 0 : x.event.level === "orange" ? 1 : 2) * 10000 + (urgent.has(x.campaign) ? 0 : 5000) + x.km;
  const seen = new Set<number>();
  return out.sort((a, b) => rank(a) - rank(b)).filter((x) => !seen.has(x.campaign) && seen.add(x.campaign));
}

/** Registers a pre-disaster price baseline for each matched region (in this server process). */
function startBaselines(matches: DisasterMatch[]) {
  for (const m of matches) {
    const id = "feed-" + m.event.id;
    const existing = DISASTERS.find((d) => d.id === id);
    if (existing) {
      if (!existing.campaigns.includes(m.campaign)) existing.campaigns.push(m.campaign);
      if (!existing.cities.includes(m.city)) existing.cities.push(m.city);
      continue;
    }
    DISASTERS.push({ id, name: m.event.title, start: new Date(m.event.at).toISOString().slice(0, 10), days: 120, campaigns: [m.campaign], cities: [m.city] });
  }
}

let mem: DisasterFeed | null = null;
export async function disasterFeed(force = false): Promise<DisasterFeed> {
  if (!force && mem && Date.now() - mem.fetchedAt < TTL) return mem;
  const cached = force ? null : await store.get<DisasterFeed>("disaster-feed-v2").catch(() => null);
  if (cached && Date.now() - cached.fetchedAt < TTL) {
    mem = cached;
  } else {
    const errors: string[] = [];
    const [a, b] = await Promise.all([
      usgs().catch((e) => (errors.push("USGS: " + (e as Error).message), [] as DisasterEvent[])),
      gdacs().catch((e) => (errors.push("GDACS: " + (e as Error).message), [] as DisasterEvent[])),
    ]);
    const events = [...b, ...a].sort((x, y) => y.at - x.at);
    try {
      loadRegistry(); // adds campaigns started on the platform to CAMPAIGNS
    } catch {}
    const orgs = await listOrgs().catch(() => ({}) as Awaited<ReturnType<typeof listOrgs>>);
    const metas: CampaignMeta[] = CAMPAIGNS.filter((m) => orgs[m.org]?.status === "verified");
    mem = { events, matches: matchEvents(events, metas), fetchedAt: Date.now(), errors };
    if (events.length || !cached) await store.set("disaster-feed-v2", mem).catch(() => {});
    else if (cached) mem = cached; // keep the last good feed if both sources failed
  }
  startBaselines(mem.matches);
  return mem;
}
