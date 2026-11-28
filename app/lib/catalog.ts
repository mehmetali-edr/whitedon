// Off-chain presentation data for campaigns. Money, goals, signers and
// invoices all live on chain; this file only adds photos and copy.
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
  /** Original Turkish text when the organiser wrote it in Turkish (the site shows English). */
  tr?: { title: string; org: string; blurb: string };
};

export const CAMPAIGNS: CampaignMeta[] = [
  {
    id: 1,
    slug: "earthquake-relief",
    title: "Earthquake emergency relief",
    category: 0,
    urgent: true,
    goalUsd: 50000,
    location: "Malatya, Türkiye",
    org: "Anatolia Relief Network",
    blurb: "Tents, blankets, hot meals and hygiene kits for families who lost their homes in the 6.1 aftershock.",
    photo: u("photo-1660479644038-cceebdaa6bdf"),
    pin: { x: 62, y: 44 },
  },
  {
    id: 2,
    slug: "village-library",
    title: "A library for 300 village kids",
    category: 1,
    urgent: false,
    goalUsd: 12000,
    location: "Kars, Türkiye",
    org: "Open Shelves Foundation",
    blurb: "Shelves, 2,500 books and a reading corner for a school that has never had a library.",
    photo: u("photo-1481627834876-b7833e8f5570"),
    pin: { x: 78, y: 30 },
  },
  {
    id: 3,
    slug: "mosque-roof",
    title: "Neighborhood mosque roof repair",
    category: 2,
    urgent: false,
    goalUsd: 18000,
    location: "Konya, Türkiye",
    org: "Mevlana District Trust",
    blurb: "The 1960s roof leaks every winter. New insulation, tiles and gutters for a mosque used by 900 families.",
    photo: u("photo-1688236032467-ce8c1f6c28d6"),
    pin: { x: 44, y: 58 },
  },
  {
    id: 4,
    slug: "animal-shelter",
    title: "Winter shelter for street animals",
    category: 3,
    urgent: false,
    goalUsd: 8000,
    location: "Ankara, Türkiye",
    org: "Paws of Ankara",
    blurb: "Insulated kennels, food and vet care for 120 dogs and cats before the first snow.",
    photo: u("photo-1542715234-bd0adb4249b7"),
    pin: { x: 46, y: 40 },
  },
  {
    id: 5,
    slug: "wildfire-saplings",
    title: "10,000 saplings after the wildfire",
    category: 4,
    urgent: false,
    goalUsd: 15000,
    location: "Muğla, Türkiye",
    org: "Green Coast Collective",
    blurb: "Native pine and oak saplings, planted by volunteers on burned hillsides and tracked for three years.",
    photo: u("photo-1590682680695-43b964a3ae17"),
    pin: { x: 22, y: 66 },
  },
  {
    id: 6,
    slug: "engineering-scholarships",
    title: "Scholarships for 40 engineering students",
    category: 5,
    urgent: false,
    goalUsd: 24000,
    location: "Diyarbakır, Türkiye",
    org: "Future Builders Fund",
    blurb: "Monthly stipends for first-generation university students from earthquake-hit towns.",
    photo: u("photo-1639765766830-d829d2fe4219"),
    pin: { x: 70, y: 56 },
  },
];

/** Adds campaigns opened by the campaign agent (runs on server and client). */
export function registerCampaigns(extra: CampaignMeta[]) {
  for (const m of extra) if (!CAMPAIGNS.some((c) => c.id === m.id)) CAMPAIGNS.push(m);
  // drop agent campaigns that were removed (e.g. demo reset)
  for (let i = CAMPAIGNS.length - 1; i >= 0; i--)
    if (CAMPAIGNS[i].id > 6 && !extra.some((m) => m.id === CAMPAIGNS[i].id)) CAMPAIGNS.splice(i, 1);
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

export const metaById = (id: number) => CAMPAIGNS.find((c) => c.id === id);
export const metaBySlug = (slug: string) => CAMPAIGNS.find((c) => c.slug === slug);

/** Human names for the demo signer keys (index = position in Campaign.signers). */
export const SIGNER_ROLES = ["Field coordinator", "Independent accountant", "Community representative"];
