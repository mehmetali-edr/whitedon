// Campaign agent: one sentence from an organiser becomes a campaign draft (title, category, goal,
// budget lines). A verified organization then opens it from its own wallet (lib/charityCampaigns.ts).
// openCampaign below is only used by demo mode, with the server test key.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { PublicKey, Transaction } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { CATEGORIES, CATEGORY_PHOTO, type CampaignMeta } from "./catalog";
import { CHAIN, USDC_MINT, toUnits } from "./chain";
import prices from "./prices.json";
import { geminiJson, hasGemini } from "./gemini";
import { looksTurkish } from "./i18n";
import { getState, keys, loadRegistry, programAs, saveRegistry, sendTx } from "./server";

export type Draft = {
  title: string;
  category: number;
  urgent: boolean;
  goalUsd: number;
  location: string;
  org: string;
  blurb: string;
  lines: { item: string; qty: number; unit: number }[];
  mode: "claude" | "gemini" | "rules";
};

const CAT_WORDS: [RegExp, number][] = [
  [/quake|flood|fire|storm|disaster|evacu|refugee|tent|relief|deprem|sel\b|yangın|afet|çadır/i, 0],
  [/librar|book|school|educat|classroom|kütüphane|kitap|okul|eğitim/i, 1],
  [/mosque|masjid|cami/i, 2],
  [/animal|dog|cat|shelter|vet|hayvan|köpek|kedi|barınak/i, 3],
  [/tree|forest|sapling|plant|ağaç|orman|fidan/i, 4],
  [/scholar|student|stipend|university|burs|öğrenci|üniversite/i, 5],
];
const KIND_TR = ["Afet yardımı", "Kütüphane ve eğitim", "Cami", "Hayvanlar", "Ağaçlandırma", "Burs"];
const LINES_BY_CAT: string[][] = [
  ["Family tent (4-person)", "Thermal blanket", "Hot meal", "Hygiene kit"],
  ["Bookshelf (oak)", "Children's book"],
  ["Roof tile bundle", "Roof insulation (m²)"],
  ["Insulated kennel", "Pet food (15 kg bag)"],
  ["Pine / oak sapling"],
  ["Monthly student stipend"],
];

function ruleDraft(text: string, lang: "en" | "tr" = "en"): Draft {
  const tr = lang === "tr";
  const category = CAT_WORDS.find(([re]) => re.test(text))?.[1] ?? 0;
  const people =
    Number(text.match(/(\d[\d,.]*)\s*(famil|people|kids|children|students|dogs|animals|trees|saplings|aile|kişi|çocuk|öğrenci|köpek|hayvan|ağaç|fidan)/i)?.[1]?.replace(/[,.]/g, "")) || 100;
  const place =
    text.match(/\b(?:in|at|near|hit|hits|of)\s+([A-Z][\w-]+)/)?.[1] ??
    text.match(/([A-ZÇĞİÖŞÜ][a-zçğıöşü]+)['’]?(?:de|da|te|ta|deki|daki)(?![a-zçğıöşü])/)?.[1] ??
    "Place not given";
  const kind = tr
    ? /flood|sel\b/i.test(text) ? "Sel yardımı" : /quake|deprem/i.test(text) ? "Deprem yardımı" : /fire|yangın/i.test(text) ? "Yangın yardımı" : KIND_TR[category]
    : /flood/i.test(text) ? "Flood relief" : /quake/i.test(text) ? "Earthquake relief" : /fire/i.test(text) ? "Wildfire relief" : CATEGORIES[category].label;
  const lines = LINES_BY_CAT[category].map((name) => {
    const p = prices.items.find((x) => x.name === name)!;
    const unit = Math.round(((p.min + p.max) / 2) * 100) / 100;
    const qty = category === 4 ? people : category === 5 ? people * 10 : Math.max(1, Math.round(people / (name.includes("tent") ? 1 : 0.5)));
    return { item: tr ? p.tr : name, qty, unit };
  });
  const goal = Math.ceil(lines.reduce((s, l) => s + l.qty * l.unit, 0) / 100) * 100;
  const urgent = category === 0 && /urgent|now|tonight|today|emergency|quake|flood|acil|bu gece|bugün|deprem|sel\b/i.test(text);
  return {
    title: (tr ? `${kind}: ${place}` : `${kind} in ${place}`).slice(0, 64),
    category,
    urgent,
    goalUsd: goal,
    location: place,
    org: tr ? "Örnek yerel ortak" : "Sample local partner",
    blurb: text.slice(0, 220),
    lines,
    mode: "rules",
  };
}

const DraftSchema = z.object({
  title: z.string().describe("Max 60 characters, plain and specific"),
  category: z.number().int().describe("0 disaster, 1 library/education, 2 mosque, 3 animals, 4 trees, 5 scholarships"),
  urgent: z.boolean(),
  location: z.string(),
  org: z.string().describe("Organiser name if given, else 'Sample local partner'"),
  blurb: z.string().describe("One or two sentences for donors"),
  lines: z.array(z.object({ item: z.string(), qty: z.number().int(), unit_usd: z.number() })).describe("2-4 budget lines using the reference price list"),
});

export async function draftCampaign(text: string, lang: "en" | "tr" = "en"): Promise<Draft> {
  const fallback = ruleDraft(text, lang);
  if (!process.env.ANTHROPIC_API_KEY && !hasGemini()) return fallback;
  try {
    const ref = prices.items.map((p) => `${p.name}: $${p.min}-$${p.max}`).join("\n");
    const system =
      "You turn one sentence from a charity organiser into a WhiteDon campaign draft. Use realistic quantities and unit prices inside the reference ranges. Do not invent organisations or facts that are not in the sentence. Mark urgent only for active disasters." +
      (lang === "tr" ? " Write the title, organiser, story and line item names in Turkish." : " Write in English.");
    const user = `Reference prices (USD per unit):\n${ref}\n\nOrganiser: "${text.slice(0, 600)}"`;
    let d: z.infer<typeof DraftSchema> | null;
    if (hasGemini()) {
      d = await geminiJson(system, user, DraftSchema);
    } else {
      const res = await new Anthropic().messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 4000,
        output_config: { effort: "low", format: zodOutputFormat(DraftSchema) },
        system,
        messages: [{ role: "user", content: user }],
      });
      d = res.stop_reason === "refusal" ? null : res.parsed_output;
    }
    if (!d || d.category < 0 || d.category > 5 || !d.lines.length) return fallback;
    const lines = d.lines.slice(0, 4).map((l) => ({ item: l.item.slice(0, 50), qty: Math.max(1, l.qty), unit: Math.max(0.01, l.unit_usd) }));
    return {
      title: d.title.slice(0, 64),
      category: d.category,
      urgent: d.urgent,
      location: d.location.slice(0, 60),
      org: d.org.slice(0, 60),
      blurb: d.blurb.slice(0, 280),
      lines,
      goalUsd: Math.ceil(lines.reduce((s, l) => s + l.qty * l.unit, 0) / 100) * 100,
      mode: hasGemini() ? "gemini" : "claude",
    };
  } catch (e) {
    console.warn("[campaign-agent] Claude unavailable, using rules:", (e as Error).message);
    return fallback;
  }
}

/** Opens the reviewed draft on chain and registers its presentation data. */
export async function openCampaign(d: Draft, mint: PublicKey = USDC_MINT): Promise<{ meta: CampaignMeta; sig: string }> {
  const state = await getState(0);
  // Sandbox campaigns use ids from 1e9 up; agent campaigns count on from the showcase ones.
  const id = Math.max(6, ...state.campaigns.map((c) => c.id).filter((x) => x < 1e9)) + 1;
  const org = keys.org;
  const tx = new Transaction().add(
    await programAs(org)
      .methods.createCampaign(
        new (await import("@anchor-lang/core")).BN(id),
        d.category,
        d.urgent,
        toUnits(Math.max(1, d.goalUsd)),
        d.title.slice(0, 64),
        CHAIN.signers.map((s) => new PublicKey(s)),
        2,
        new PublicKey(CHAIN.auditor)
      )
      // New campaigns hold Circle devnet USDC.
      .accounts({ authority: org.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .instruction()
  );
  const sig = await sendTx(tx, [org]);
  // The site is English: keep an English title/org/blurb and store the
  // organiser's Turkish words alongside (the browser translates for TR users).
  const turkish = looksTurkish(`${d.title} ${d.org} ${d.blurb}`);
  const en = turkish ? ruleDraft(d.blurb || d.title, "en") : null;
  const enTitle = en ? en.title : d.title;
  const enOrg = turkish && /örnek|yerel ortak/i.test(d.org) ? "Sample local partner" : d.org;
  const enBlurb = en
    ? `${en.title}: ${d.lines.map((l) => `${l.qty} × ${prices.items.find((p) => p.tr === l.item)?.name ?? l.item}`).join(", ") || "help for families in need"}.`
    : d.blurb;
  const slug = enTitle.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) + "-" + id;
  const meta: CampaignMeta = {
    id,
    slug,
    title: enTitle,
    category: d.category,
    urgent: d.urgent,
    goalUsd: d.goalUsd,
    location: d.location,
    org: enOrg,
    blurb: enBlurb,
    ...(turkish ? { tr: { title: d.title, org: d.org, blurb: d.blurb } } : {}),
    photo: CATEGORY_PHOTO[d.category],
    pin: { x: 20 + ((id * 37) % 60), y: 25 + ((id * 23) % 45) },
  };
  saveRegistry([...loadRegistry().filter((m) => m.id !== id), meta]);
  return { meta, sig };
}
