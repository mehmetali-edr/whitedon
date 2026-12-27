// Pure intent rules for the donation assistant: is this message a request to give,
// or just chat (thanks, a greeting, a question)? Chat gets a short answer and no split.
export type Intent = "donate" | "chat";
export type ChatKind = "thanks" | "greeting" | "trust" | "how" | "other";
export type Lang = "en" | "tr";

const CAUSE = /quake|earthquake|disaster|flood|emergency|relief|homeless|\btents?\b|librar|\bbooks?\b|educat|school|\bkids?\b|child|mosque|masjid|animal|\bdogs?\b|\bcats?\b|\bpets?\b|shelter|\btrees?\b|forest|sapling|climate|scholar|student|zakat|deprem|afet|\bsel\b|çadır|evsiz|kütüphane|kitap|eğitim|okul|çocuk|cami|mescit|hayvan|köpek|kedi|barınak|ağaç|fidan|orman|burs|öğrenci|zekat|zekât/i;
const GIVE = /\b(donate|donation|give|giving|gift|support|help out|split|send)\b|most need|urgent|wherever|bağış|bağışla|yardım etmek|destek ol|göndermek|ihtiyaç|acil|nereye|en çok/i;
const MONEY = /[$€£₺]\s?\d|\d+\s?(k\b|usd|dollars?|bucks|dolar|tl\b|try\b|lira|eur\b|euros?|gbp\b|pounds?|[$€£₺])/i;
const QUESTION = /\b(how|why|safe|trust|work)\b|nasıl|neden|güven|güvenli|çalışıyor/i;

export function detectIntent(text: string): Intent {
  if (MONEY.test(text) || CAUSE.test(text)) return "donate";
  if (GIVE.test(text) && !QUESTION.test(text)) return "donate";
  return "chat";
}

export function chatKind(text: string): ChatKind {
  const t = text.toLowerCase().trim();
  if (/thank|thx|cheers|teşekkür|tesekkur|sağ ?ol|sag ?ol|eyvallah|çok iyi/.test(t)) return "thanks";
  if (/^(hi|hello|hey|selam|merhaba|slm|sa|selamün|günaydın|iyi akşamlar)\b/.test(t)) return "greeting";
  if (/safe|trust|scam|steal|fraud|güven|dolandır|çal(ar|ınır)|nereden bil/.test(t)) return "trust";
  if (/how|what is|what does|nasıl|nedir|ne işe|ne yap/.test(t)) return "how";
  return "other";
}

const REPLIES: Record<ChatKind, Record<Lang, string>> = {
  thanks: {
    en: `You're welcome! Whenever you want to give, tell me a budget and a cause, for example "$40 for the quake and the library".`,
    tr: `Rica ederim! Bağış yapmak istediğinde bütçeni ve amacını yazman yeterli, örneğin "40 dolar deprem ve kütüphane için".`,
  },
  greeting: {
    en: `Hi! I can split a test gift across the sample campaigns for you. Try "$50 wherever it's needed most".`,
    tr: `Merhaba! Test bağışını örnek kampanyalara bölüştürebilirim. Örneğin "50 dolar en çok ihtiyaç olan yere" yaz.`,
  },
  trust: {
    en: `Your gift never reaches the charity's account. It waits in an on-chain vault and is paid straight to a registered supplier, only after an independent signer approves the invoice. You can follow every step on Track a donation.`,
    tr: `Bağışın derneğin hesabına hiç girmez. Zincirdeki bir kasada bekler, bağımsız bir imzacı faturayı onaylayınca doğrudan kayıtlı malzemeciye ödenir. Her adımı "Track a donation" sayfasından takip edebilirsin.`,
  },
  how: {
    en: `Tell me how much you want to give and what you care about. I suggest a split, you adjust it, and you approve once in your own wallet. I never move money myself.`,
    tr: `Ne kadar bağışlamak istediğini ve neyi önemsediğini yaz. Ben bir dağılım öneririm, sen tutarları değiştirirsin ve cüzdanında tek seferde onaylarsın. Parayı ben hiç hareket ettirmem.`,
  },
  other: {
    en: `I help split a gift across campaigns. Which cause would you like to support, and roughly how much?`,
    tr: `Bağışını kampanyalara bölüştürmeye yardım ediyorum. Hangi amacı desteklemek istersin, yaklaşık ne kadar?`,
  },
};

export function chatReply(text: string, lang: Lang): string {
  return REPLIES[chatKind(text)][lang];
}

/** Answer in the language the donor wrote in; fall back to the page language. */
export function replyLang(text: string, pageLang: Lang): Lang {
  if (/[çğıöşüÇĞİÖŞÜ]|\b(bağış|yardım|için|dolar|istiyorum|merhaba|selam|teşekkür|tesekkur|nasıl|güvenli|çocuk|nereye|sağol)\b/i.test(text)) return "tr";
  if (/\b(the|and|for|thanks|thank|hello|hi|how|is|want|give|donate)\b/i.test(text)) return "en";
  return pageLang;
}

/** Which campaign categories a message names (index into CATEGORIES). */
export const KEYWORDS: [RegExp, number][] = [
  // whole words: "education" holds "cat", "already" holds "read", "content" holds "tent"
  [/quake|earthquake|disaster|flood|emergency|relief|homeless|\btents?\b|deprem|afet|\bsel\b|çadır|evsiz/i, 0],
  [/librar|\bbooks?\b|educat|school|\bkids?\b|child|\breading\b|kütüphane|kitap|eğitim|okul|çocuk/i, 1],
  [/mosque|masjid|prayer|\bcami|mescit/i, 2],
  [/animal|\bdogs?\b|\bcats?\b|\bpets?\b|\bshelters?\b|\bpaws?\b|hayvan|köpek|kedi|barınak|pati\b/i, 3],
  [/\btrees?\b|forest|sapling|climate|wildfire|\bplant(s|ing)?\b|ağaç|fidan|orman|yangın/i, 4],
  [/scholar|student|university|stipend|engineer|burs|öğrenci|üniversite/i, 5],
];
export const causeCategories = (text: string) => KEYWORDS.filter(([re]) => re.test(text)).map(([, c]) => c);
