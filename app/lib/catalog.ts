// Off-chain presentation data for campaigns. Money, goals, signers and
// invoices all live on chain; this file only adds photos and copy.
// The showcase campaigns are samples: places, organizations and stories are made up.
// Photos: Unsplash (free license, https://unsplash.com/license).

export const CATEGORIES = [
  { key: "disaster", label: "Disaster relief", icon: "⚡" },
  { key: "education", label: "Library & education", icon: "📚" },
  { key: "mosque", label: "Mosque", icon: "🕌" },
  { key: "animals", label: "Animals", icon: "🐾" },
  { key: "trees", label: "Trees", icon: "🌱" },
  { key: "scholarship", label: "Scholarships", icon: "🎓" },
] as const;

const u = (id: string, w = 1200) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=70`;

export const HERO_PHOTO = u("photo-1650638727175-347f9f3a83c8", 1800);
/** Tent camp at dusk feel; warm grading is added in CSS. */
/** Lake at sunset with branch silhouettes: background of the faith stage. */
export const SUNSET_PHOTO = u("photo-1495616811223-4d98c6e9c869", 2000);
export const CINE_PHOTO = u("photo-1724349620843-99aba60eab8d", 2000);

export type CampaignMeta = {
  id: number;
  slug: string;
  title: string;
  category: number;
  urgent: boolean;
  goalUsd: number;
  location: string;
  org: string;
  blurb: string;
  photo: string;
  /** Rough map position on the "Trace your donations" band, 0-100. */
  pin: { x: number; y: number };
  /** Zakat classes this campaign serves (lib/zakat.ts); only for zakat-eligible categories. */
  asnaf?: import("./zakat").AsnafKey[];
  /** Original Turkish text when the organiser wrote it in Turkish (the site shows English). */
  tr?: { title: string; org: string; blurb: string };
};

/** The six showcase campaigns, opened on the new rules (v6). Ids from 3e9 keep them clear of the
 *  numbered campaigns (agent campaigns count on from those) and of the sandbox (1e9 to 2e9). */
const SHOWCASE_BASE = 3_000_000_000;
// 5 and 6 (saplings, scholarships) were rebuilt as 7 and 9 with fitting test suppliers; the old ones are in ARCHIVE.
// 8 is an unlisted misfire: its invoice name matched "book" prices and the Auditor held it, so 9 replaced it.
export const SHOWCASE_IDS = [1, 2, 3, 4, 7, 9].map((n) => SHOWCASE_BASE + n);
export const LEAD_ID = SHOWCASE_IDS[0];

/** Every place, organization and story here is made up for the demo. */
const SAMPLES: Omit<CampaignMeta, "id">[] = [
  {
    slug: "earthquake-relief",
    title: "Earthquake emergency relief",
    category: 0,
    asnaf: ["fuqara", "masakin"],
    urgent: true,
    goalUsd: 5000,
    location: "Kestovar, fictional place",
    org: "Kestovar Relief Network",
    blurb: "Tents, blankets, food parcels and hygiene kits for families who lost their homes. A sample campaign with a made-up story.",
    photo: u("photo-1660479644038-cceebdaa6bdf"),
    pin: { x: 62, y: 44 },
  },
  {
    slug: "village-library",
    title: "A library for 300 village kids",
    category: 1,
    urgent: false,
    goalUsd: 3000,
    location: "Quillmere, fictional place",
    org: "Quillmere Open Shelves",
    blurb: "Shelves, books and a reading corner for a school that has never had a library. A sample campaign with a made-up story.",
    photo: u("photo-1481627834876-b7833e8f5570"),
    pin: { x: 78, y: 30 },
  },
  {
    slug: "mosque-roof",
    title: "Neighborhood mosque roof repair",
    category: 2,
    urgent: false,
    goalUsd: 4000,
    location: "Orlenfell, fictional place",
    org: "Orlenfell District Trust",
    blurb: "The old roof leaks every winter. New insulation, tiles and gutters. A sample campaign with a made-up story.",
    photo: u("photo-1688236032467-ce8c1f6c28d6"),
    pin: { x: 44, y: 58 },
  },
  {
    slug: "animal-shelter",
    title: "Winter shelter for street animals",
    category: 3,
    urgent: false,
    goalUsd: 2000,
    location: "Marrowick, fictional place",
    org: "Paws of Marrowick",
    blurb: "Insulated kennels, food and vet care for dogs and cats before the first snow. A sample campaign with a made-up story.",
    photo: u("photo-1542715234-bd0adb4249b7"),
    pin: { x: 46, y: 40 },
  },
  {
    slug: "wildfire-saplings",
    title: "10,000 saplings after the wildfire",
    category: 4,
    urgent: false,
    goalUsd: 11000,
    location: "Vellamar, fictional place",
    org: "Vellamar Green Collective",
    blurb: "Native pine and oak saplings, planted by volunteers on burned hillsides. A sample campaign with a made-up story.",
    photo: u("photo-1590682680695-43b964a3ae17"),
    pin: { x: 22, y: 66 },
  },
  {
    slug: "engineering-scholarships",
    title: "Scholarships for 40 engineering students",
    category: 5,
    asnaf: ["fuqara"],
    urgent: false,
    goalUsd: 6000,
    location: "Tolvarin, fictional place",
    org: "Tolvarin Builders Fund",
    blurb: "Monthly stipends for first-generation university students. A sample campaign with a made-up story.",
    photo: u("photo-1639765766830-d829d2fe4219"),
    pin: { x: 70, y: 56 },
  },
];

/** Campaigns the site offers: the showcase, plus any opened on /start (added at run time). */
export const CAMPAIGNS: CampaignMeta[] = SAMPLES.map((m, i) => ({ ...m, photo: "/giving/" + m.slug + ".webp", id: SHOWCASE_IDS[i] }));

/** The first version's campaigns (old rules). Their on-chain titles stay as they were written; they
 *  are listed on /archive only and take no new gifts. `now` is the campaign that replaced them. */
const old = (id: number, now: number, slug: string, title: string, goalUsd: number): CampaignMeta & { now: string } => ({
  ...SAMPLES[now], id, slug: "archive-" + slug, title, goalUsd, urgent: false, location: "Old sample campaign", now: SAMPLES[now].slug,
  blurb: "Archive: a sample campaign from the first version of WhiteDon, on the old rules. It takes no new gifts.",
});
/** An earlier sample of a showcase campaign on the new rules, replaced because the test food supplier was paid for something else. */
function rebuilt(id: number, now: number, slug: string, goalUsd: number, what: string): CampaignMeta & { now: string } {
  return {
    ...SAMPLES[now], id, slug: "archive-" + slug, goalUsd, urgent: false, location: "Earlier sample campaign", now: SAMPLES[now].slug,
    blurb: `Archive: an earlier sample of this campaign. The test food supplier was paid for ${what}, so the sample was rebuilt with a fitting test supplier. It takes no new gifts; gifts and receipts made here stay as they are.`,
  };
}
export const ARCHIVE = [
  old(1, 0, "earthquake-relief", "Earthquake emergency relief", 50000),
  old(2, 1, "village-library", "A library for 300 village kids", 12000),
  old(3, 2, "mosque-roof", "Neighborhood mosque roof repair", 18000),
  old(4, 3, "animal-shelter", "Winter shelter for street animals", 8000),
  old(5, 4, "wildfire-saplings", "10,000 saplings after the wildfire", 15000),
  old(6, 5, "engineering-scholarships", "Scholarships for 40 engineering students", 24000),
  old(8, 0, "flood-relief-8", "Flood relief in Rize", 19800),
  old(18, 0, "winter-coats-18", "Winter coats for 200 children in Kars", 9000),
  rebuilt(SHOWCASE_BASE + 5, 4, "wildfire-saplings-v6", 11000, "its saplings"),
  rebuilt(SHOWCASE_BASE + 6, 5, "engineering-scholarships-v6", 6000, "its student costs"),
];
export const archived = (id: number) => ARCHIVE.find((m) => m.id === id);

const FIXED = new Set([...SHOWCASE_IDS, ...ARCHIVE.map((m) => m.id)]);
/** Adds campaigns opened by the campaign agent (runs on server and client). */
export function registerCampaigns(extra: CampaignMeta[]) {
  const add = extra.filter((m) => !FIXED.has(m.id));
  for (const m of add) if (!CAMPAIGNS.some((c) => c.id === m.id)) CAMPAIGNS.push(m);
  // drop agent campaigns that were removed (e.g. demo reset)
  for (let i = CAMPAIGNS.length - 1; i >= 0; i--)
    if (!FIXED.has(CAMPAIGNS[i].id) && !add.some((m) => m.id === CAMPAIGNS[i].id)) CAMPAIGNS.splice(i, 1);
}

/** Default photo per category, for agent-created campaigns. */
export const CATEGORY_PHOTO = [
  u("photo-1724349620843-99aba60eab8d"),
  u("photo-1481627834876-b7833e8f5570"),
  u("photo-1688236032467-ce8c1f6c28d6"),
  u("photo-1542715234-bd0adb4249b7"),
  u("photo-1590682680695-43b964a3ae17"),
  u("photo-1639765766830-d829d2fe4219"),
];

export const BADGES = [
  { name: "Helping Hand", tint: "#ff6b81" },
  { name: "Cornerstone", tint: "#4f8cff" },
  { name: "Partner in Good", tint: "#12a37a" },
  { name: "Paw Friend", tint: "#f2994a" },
  { name: "Sapling", tint: "#27ae60" },
  { name: "Future Builder", tint: "#8b5cf6" },
];
export const LEVELS = [
  { name: "Bronze", min: 0 },
  { name: "Silver", min: 100 },
  { name: "Gold", min: 500 },
];
export const levelFor = (total: number) => [...LEVELS].reverse().find((l) => total >= l.min)!;

export const metaById = (id: number): CampaignMeta | undefined => CAMPAIGNS.find((c) => c.id === id) ?? archived(id);
export const metaBySlug = (slug: string): CampaignMeta | undefined => CAMPAIGNS.find((c) => c.slug === slug) ?? ARCHIVE.find((c) => c.slug === slug);

const chainTitles = new Map<number, string>();
/** On-chain titles, for campaigns this site has no page data for (demo replays, sandbox runs). */
export const registerTitles = (cs: { id: number; title: string }[]) => cs.forEach((c) => chainTitles.set(c.id, c.title));
export function campaignName(id: number) {
  if (archived(id)) return archived(id)!.title + " (archive)";
  const t = metaById(id)?.title;
  if (t) return t;
  const c = chainTitles.get(id);
  return c ? c + (/sandbox/i.test(c) ? "" : " (test run)") : "Test run";
}

/** Human names for the demo signer keys (index = position in Campaign.signers). */
export const SIGNER_ROLES = ["Field coordinator", "Accountant (test role)", "Community representative"];
