// Donation assistant: turns one sentence ("I have $200, I want to help kids
// and the quake") into a suggested split across campaigns. It only suggests;
// the donor edits the plan and signs ONE transaction in their own wallet.
import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { CATEGORIES, SHOWCASE_IDS, metaById, type CampaignMeta } from "./catalog";
import { usd, type ChainState } from "./chain";
import { geminiJson, hasGemini } from "./gemini";
import { chatKind, chatReply, detectIntent, replyLang } from "./assistantIntent";

/** The assistant only suggests the showcase: never the archive, a demo replay or a test campaign. */
const CAMPAIGNS = SHOWCASE_IDS.map((id) => metaById(id)) as CampaignMeta[];

export type Allocation = { campaignId: number; amount: number; reason: string };
export type Plan = { reply: string; budget: number; allocations: Allocation[]; mode: "claude" | "gemini" | "rules"; intent: "donate" | "chat" };

/** A conversational answer: no budget and no split, so the widget shows no donate button. */
export function chatPlan(text: string, lang: "en" | "tr", mode: Plan["mode"] = "rules", reply?: string): Plan {
  return { reply: reply || chatReply(text, lang), budget: 0, allocations: [], mode, intent: "chat" };
}

const KEYWORDS: [RegExp, number][] = [
  [/quake|earthquake|disaster|flood|emergency|relief|homeless|tent|deprem|afet|sel\b|çadır|evsiz/i, 0],
  [/librar|book|educat|school|kid|child|read|kütüphane|kitap|eğitim|okul|çocuk/i, 1],
  [/mosque|masjid|prayer|cami|mescit/i, 2],
  [/animal|dog|cat|pet|shelter|paw|hayvan|köpek|kedi|barınak|pati/i, 3],
  [/tree|forest|sapling|climate|wildfire|green|plant|ağaç|fidan|orman|yangın/i, 4],
  [/scholar|student|university|stipend|engineer|burs|öğrenci|üniversite/i, 5],
];

function need(state: ChainState | null, id: number) {
  const c = state?.campaigns.find((x) => x.id === id);
  const meta = CAMPAIGNS.find((m) => m.id === id)!;
  return Math.max(0, (c?.goal ?? meta.goalUsd) - (c?.raised ?? 0));
}

function parseBudget(text: string) {
  const m = text.replace(/,/g, "").match(/\$\s?(\d+(?:\.\d+)?)(k\b)?|(\d+(?:\.\d+)?)\s?(k\b|usd|dollars|bucks|dolar|\$)/i);
  if (!m) return null;
  let v = Number(m[1] ?? m[3]);
  if ((m[2] ?? m[4])?.toLowerCase() === "k") v *= 1000;
  return v > 0 ? v : null;
}

export function rulePlan(text: string, state: ChainState | null, lang: "en" | "tr" = "en"): Plan {
  if (detectIntent(text) === "chat") return chatPlan(text, lang);
  const tr = lang === "tr";
  const budget = Math.round(Math.min(10000, parseBudget(text) ?? 50));
  const cats = KEYWORDS.filter(([re]) => re.test(text)).map(([, c]) => c);
  let ids = CAMPAIGNS.filter((m) => cats.includes(m.category)).map((m) => m.id);
  if (/most need|urgent|wherever|anywhere|best|en çok|ihtiyaç|acil|nereye/i.test(text) || ids.length === 0) {
    const urgent = CAMPAIGNS.filter((m) => m.urgent).map((m) => m.id);
    const gaps = CAMPAIGNS.filter((m) => !m.urgent)
      .sort((a, b) => need(state, b.id) / b.goalUsd - need(state, a.id) / a.goalUsd)
      .slice(0, 2)
      .map((m) => m.id);
    ids = [...new Set([...ids, ...urgent, ...gaps])];
  }
  const weights = ids.map((id) => (CAMPAIGNS.find((m) => m.id === id)!.urgent ? 1.5 : 1));
  const total = weights.reduce((a, b) => a + b, 0);
  let left = budget;
  const allocations = ids.map((id, i) => {
    const amt = i === ids.length - 1 ? left : Math.floor((budget * weights[i]) / total);
    left -= amt;
    const m = CAMPAIGNS.find((x) => x.id === id)!;
    return {
      campaignId: id,
      amount: amt,
      reason: m.urgent
        ? tr ? `Acil (örnek kampanya): hedefe ${usd(need(state, id))} kaldı.` : `Urgent sample campaign: ${usd(need(state, id))} left to reach the goal.`
        : tr ? `Hedefe ulaşmak için ${usd(need(state, id))} kaldı.` : `${CATEGORIES[m.category].label}: ${usd(need(state, id))} left to reach the goal.`,
    };
  });
  return {
    budget,
    allocations,
    mode: "rules",
    intent: "donate",
    reply: tr ? `${usd(budget)} için ${allocations.length} kampanyaya bir dağılım önerdim. İstediğin tutarı değiştir, sonra cüzdanında tek seferde onayla.` : `Here is a split of ${usd(budget)} across ${allocations.length} campaign${allocations.length > 1 ? "s" : ""}. Adjust any amount, then approve once in your wallet.`,
  };
}

const PlanSchema = z.object({
  intent: z.enum(["donate", "chat"]).describe("donate only if the donor asks to give, names a budget or a cause. Thanks, greetings, small talk and questions are chat."),
  reply: z.string().describe("Two short sentences to the donor, warm and concrete."),
  budget_usd: z.number(),
  allocations: z.array(z.object({ campaign_id: z.number().int(), amount_usd: z.number(), reason: z.string() })).describe("Empty when intent is chat."),
});

const SYSTEM = `You are WhiteDon's donation assistant. You help a donor split a gift across the sample campaigns on WhiteDon. This is a demo on Solana devnet: test money, made-up campaigns, places and organizations. Never say or imply that a campaign, organization or need is real or verified.
Only suggest campaigns from the list you are given. Never exceed the donor's budget; whole dollars, at least $5 each. If the donor wants to give but states no budget, suggest $50.
Not every message is a donation request. Thanks, greetings, small talk and questions about WhiteDon get intent "chat", a short answer and NO allocations. Never invent a donation the donor did not ask for.
How WhiteDon works, for questions: a gift waits in an on-chain vault, never in the charity's account, and is paid to a registered supplier only after an independent signer approves the invoice; every step is on Track a donation.
Prefer urgent campaigns and campaigns far from their goal when the donor's wish is broad. Explain each pick in one short line with a number.
You only suggest; the donor confirms in their own wallet. Nothing has been given yet when you answer: say "I suggest", never that a gift was sent, allocated or is an emergency for real families. Do not give religious, legal, tax or financial advice.`;

export async function planDonation(text: string, state: ChainState | null, pageLang: "en" | "tr" = "en"): Promise<Plan> {
  const lang = replyLang(text, pageLang);
  const fallback = rulePlan(text, state, lang);
  if (fallback.intent === "chat" && ["thanks", "greeting"].includes(chatKind(text))) return fallback;
  if (!process.env.ANTHROPIC_API_KEY && !hasGemini()) return fallback;
  try {
    const list = CAMPAIGNS.map((m) => {
      const c = state?.campaigns.find((x) => x.id === m.id);
      return `- id ${m.id}: ${m.title} (${CATEGORIES[m.category].label}, ${m.location}${m.urgent ? ", URGENT" : ""}) raised ${usd(c?.raised ?? 0)} of ${usd(m.goalUsd)}, paid out ${usd(c?.spent ?? 0)}`;
    }).join("\n");
    const system = SYSTEM + (lang === "tr" ? "\nWrite the reply and every reason in Turkish." : "");
    const user = `Campaigns:\n${list}\n\nDonor says: "${text.slice(0, 500)}"`;
    let p: z.infer<typeof PlanSchema> | null;
    if (hasGemini()) {
      p = await geminiJson(system, user, PlanSchema);
    } else {
      const res = await new Anthropic().messages.parse({
        model: "claude-opus-5-5",
        max_tokens: 4000,
        output_config: { effort: "low", format: zodOutputFormat(PlanSchema) },
        system,
        messages: [{ role: "user", content: user }],
      });
      p = res.stop_reason === "refusal" ? null : res.parsed_output;
    }
    if (!p) return fallback;
    const mode = hasGemini() ? "gemini" : "claude";
    if (p.intent === "chat") return chatPlan(text, lang, mode, p.reply.trim());
    const budget = Math.min(10000, p.budget_usd > 0 ? p.budget_usd : fallback.budget);
    const allocations = p.allocations
      .filter((a) => CAMPAIGNS.some((m) => m.id === a.campaign_id) && a.amount_usd >= 1)
      .map((a) => ({ campaignId: a.campaign_id, amount: Math.round(a.amount_usd), reason: a.reason }));
    const sum = allocations.reduce((s, a) => s + a.amount, 0);
    if (!allocations.length || sum > budget + 1) return fallback;
    return { reply: p.reply, budget, allocations, mode, intent: "donate" };
  } catch (e) {
    console.warn("[assistant] Claude unavailable, using rules:", (e as Error).message);
    return fallback;
  }
}
