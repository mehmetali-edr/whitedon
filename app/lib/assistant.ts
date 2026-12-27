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
import { causeCategories, chatKind, chatReply, detectIntent, replyLang } from "./assistantIntent";
import { parseMoney } from "./money";

/** The assistant only suggests the showcase: never the archive, a demo replay or a test campaign. */
const CAMPAIGNS = SHOWCASE_IDS.map((id) => metaById(id)) as CampaignMeta[];

export type Allocation = { campaignId: number; amount: number; reason: string };
/** currency: what the gift is paid in (test US dollars); askCurrency: the donor wrote another currency, so we ask */
export type Plan = { reply: string; budget: number; allocations: Allocation[]; mode: "claude" | "gemini" | "rules"; intent: "donate" | "chat"; currency?: "USD"; askCurrency?: string };

/** The donor wrote an amount in a currency WhiteDon does not take: ask, never convert silently. */
function currencyQuestion(amount: number, currency: string, lang: "en" | "tr"): Plan {
  const reply = lang === "tr"
    ? `${amount} ${currency} yazdın. WhiteDon bağışları (test) ABD doları ile yapılır ve tutarı kendim çevirmem. Dolar olarak ne kadar vermek istersin? Örneğin "${Math.max(5, Math.round(amount / 40))} dolar".`
    : `You wrote ${amount} ${currency}. WhiteDon gifts are in (test) US dollars, and I do not convert amounts myself. How much would you like to give in dollars? For example "$${Math.max(5, Math.round(amount))}".`;
  return { reply, budget: 0, allocations: [], mode: "rules", intent: "chat", askCurrency: currency };
}

/** A conversational answer: no budget and no split, so the widget shows no donate button. */
export function chatPlan(text: string, lang: "en" | "tr", mode: Plan["mode"] = "rules", reply?: string): Plan {
  return { reply: reply || chatReply(text, lang), budget: 0, allocations: [], mode, intent: "chat" };
}



function need(state: ChainState | null, id: number) {
  const c = state?.campaigns.find((x) => x.id === id);
  const meta = CAMPAIGNS.find((m) => m.id === id)!;
  return Math.max(0, (c?.goal ?? meta.goalUsd) - (c?.raised ?? 0));
}

function parseBudget(text: string, lang: "en" | "tr") {
  const m = parseMoney(text, lang);
  return m && !("unsupported" in m) ? m.amount : null;
}

export function rulePlan(text: string, state: ChainState | null, lang: "en" | "tr" = "en"): Plan {
  if (detectIntent(text) === "chat") return chatPlan(text, lang);
  const money = parseMoney(text, lang);
  if (money && "unsupported" in money) return currencyQuestion(money.amount, money.currency, lang);
  const tr = lang === "tr";
  // in cents, so $10.50 stays $10.50
  const budget = Math.round(Math.min(10000, parseBudget(text, lang) ?? 50) * 100) / 100;
  const cats = causeCategories(text);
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
  let left = Math.round(budget * 100);
  const allocations = ids.map((id, i) => {
    const cents = i === ids.length - 1 ? left : Math.floor((Math.round(budget * 100) * weights[i]) / total);
    left -= cents;
    const amt = cents / 100;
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
    currency: "USD",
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
  if (fallback.askCurrency) return fallback;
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
    // the amount the donor typed wins over the model's reading of it
    const typed = parseBudget(text, lang);
    const budget = Math.min(10000, typed ?? (p.budget_usd > 0 ? p.budget_usd : fallback.budget));
    const allocations = p.allocations
      .filter((a) => CAMPAIGNS.some((m) => m.id === a.campaign_id) && a.amount_usd >= 1)
      .map((a) => ({ campaignId: a.campaign_id, amount: Math.round(a.amount_usd * 100) / 100, reason: a.reason }));
    const sum = Math.round(allocations.reduce((s, a) => s + a.amount, 0) * 100) / 100;
    if (!allocations.length || sum > budget + 0.001) return fallback;
    return { reply: p.reply, budget, allocations, mode, intent: "donate", currency: "USD" };
  } catch (e) {
    console.warn("[assistant] Claude unavailable, using rules:", (e as Error).message);
    return fallback;
  }
}
