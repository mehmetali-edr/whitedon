// Moving zakat records to a new device (pure, unit-tested). The people list, each person's assets,
// wallets, method and the private salt that links a person to their history on WhiteDon's server
// live only in this browser; a backup file carries them. Restoring never silently replaces records.
export const BACKUP_KIND = "whitedon-zakat-backup";
export const BACKUP_VERSION = 1;
/** Only these keys (and their per-person ":id" variants) go into a backup. */
export const BACKUP_KEYS = ["whitedon-zakat-people", "whitedon-my-assets", "whitedon-zakat-wallets", "whitedon-madhhab", "whitedon-statement-name", "whitedon-zakat-basis"];
export type Backup = { kind: typeof BACKUP_KIND; version: number; at: string; data: Record<string, string> };

const inScope = (k: string) => BACKUP_KEYS.some((b) => k === b || k.startsWith(b + ":"));

export function makeBackup(entries: [string, string][], at = new Date()): Backup {
  return { kind: BACKUP_KIND, version: BACKUP_VERSION, at: at.toISOString(), data: Object.fromEntries(entries.filter(([k]) => inScope(k))) };
}

export type RestorePlan =
  | { ok: false; error: string }
  | { ok: true; keys: string[]; people: string[]; replaces: string[]; otherSalt: boolean; at: string };

/** Checks a backup file against what this browser holds. Nothing is written here. */
export function planRestore(raw: string, current: Record<string, string>): RestorePlan {
  let b: Backup;
  try {
    b = JSON.parse(raw);
  } catch {
    return { ok: false, error: "This is not a WhiteDon backup file (it is not JSON)." };
  }
  if (b?.kind !== BACKUP_KIND || typeof b.data !== "object" || !b.data) return { ok: false, error: "This is not a WhiteDon zakat backup file." };
  if (b.version > BACKUP_VERSION) return { ok: false, error: "This backup was made by a newer WhiteDon. Update the page and try again." };
  const keys = Object.keys(b.data).filter(inScope);
  if (!keys.length) return { ok: false, error: "The backup holds no zakat records." };
  for (const k of keys) if (typeof b.data[k] !== "string") return { ok: false, error: `The backup entry ${k} is damaged.` };
  let people: { salt: string; list: { name: string }[] } | null = null;
  try {
    people = JSON.parse(b.data["whitedon-zakat-people"] ?? "null");
  } catch {
    return { ok: false, error: "The people list in the backup is damaged." };
  }
  if (people && (typeof people.salt !== "string" || !Array.isArray(people.list))) return { ok: false, error: "The people list in the backup is damaged." };
  let mine: { salt?: string; list?: unknown[] } | null = null;
  try { mine = JSON.parse(current["whitedon-zakat-people"] ?? "null"); } catch {}
  // a different salt here means this browser already links its own people to other records
  const otherSalt = !!people && !!mine?.salt && mine.salt !== people.salt && (mine.list?.length ?? 0) > 0;
  return {
    ok: true,
    keys,
    people: ["Me", ...(people?.list.map((p) => p.name) ?? [])],
    replaces: keys.filter((k) => k in current && current[k] !== b.data[k]),
    otherSalt,
    at: b.at,
  };
}

/** The entries to write: the backup's, plus a copy of everything it replaces under a dated key. */
export function restoreWrites(raw: string, current: Record<string, string>, now = new Date()): [string, string][] {
  const plan = planRestore(raw, current);
  if (!plan.ok) throw new Error(plan.error);
  const b = JSON.parse(raw) as Backup;
  const kept = makeBackup(plan.replaces.map((k) => [k, current[k]]), now);
  return [
    ...(plan.replaces.length ? ([[`whitedon-backup-before-restore-${now.toISOString().slice(0, 19)}`, JSON.stringify(kept)]] as [string, string][]) : []),
    ...plan.keys.map((k) => [k, b.data[k]] as [string, string]),
  ];
}

/** An opt-in calendar reminder (.ics) for the end of a zakat period; nothing is sent anywhere. */
export function periodReminder(endsAt: Date, who: string, url: string) {
  const d = (x: Date) => x.toISOString().replace(/[-:]/g, "").slice(0, 8);
  const next = new Date(endsAt.getTime() + 86_400_000);
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//WhiteDon//Zakat reminder//EN",
    "BEGIN:VEVENT",
    `UID:whitedon-zakat-${d(endsAt)}-${who.replace(/[^A-Za-z0-9]/g, "")}@whitedon`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`,
    `DTSTART;VALUE=DATE:${d(endsAt)}`, `DTEND;VALUE=DATE:${d(next)}`,
    `SUMMARY:Zakat period ends (${who.replace(/[,;\n]/g, " ")})`,
    `DESCRIPTION:The zakat period you set on WhiteDon ends today. Check the amount and pay: ${url}`,
    "BEGIN:VALARM", "TRIGGER:-P3D", "ACTION:DISPLAY", "DESCRIPTION:Zakat period ends in 3 days", "END:VALARM",
    "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n");
}
