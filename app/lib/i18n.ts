// Tiny EN/TR string table for parts the browser translator cannot reach
// (live chat messages). Language = Turkish when the page has been translated
// to Turkish or the donor writes in Turkish.
export type Lang = "en" | "tr";

export function pageLang(): Lang {
  if (typeof document === "undefined") return "en";
  const h = document.documentElement;
  return h.lang?.toLowerCase().startsWith("tr") || h.className.includes("translated") ? "tr" : "en";
}

export function looksTurkish(text: string) {
  return /[çğıöşüÇĞİÖŞÜ]|\b(bağış|yardım|için|dolar|var|istiyorum|deprem|çocuk|hayvan|ağaç|cami|burs|kitap|nereye)\b/i.test(text);
}

/** Keyed by showcase campaign (SHOWCASE_IDS). */
export const TITLE_TR: Record<number, string> = {
  3000000001: "Deprem acil yardım",
  3000000002: "300 köy çocuğu için kütüphane",
  3000000003: "Mahalle camisinin çatı onarımı",
  3000000004: "Sokak hayvanlarına kış barınağı",
  3000000005: "Yangın sonrası 10.000 fidan",
  3000000006: "40 mühendislik öğrencisine burs",
  3000000007: "Yangın sonrası 10.000 fidan",
  3000000009: "40 mühendislik öğrencisine burs",
};

export const T = {
  en: {
    hello: "Hi! Tell me what you care about and your budget. I'll suggest a split across the sample campaigns (test money), and you approve it once in your wallet.",
    title: "Donation assistant",
    sub: "Suggests only. You approve in your wallet.",
    starters: ["I have $100. Send it where it's needed most.", "$60 for kids' education and animals", "I want to help earthquake families with $250"],
    placeholder: "e.g. $80 for the quake and trees",
    send: "Send",
    thinking: "Thinking…",
    donate: (amt: string) => `Donate ${amt} · one approval`,
    connect: "Connect wallet to donate",
    byClaude: "Planned by Claude.",
    byGemini: "Planned by Gemini.",
    byRules: "Planned by the rule engine.",
    nothing: "Nothing moves until you sign.",
    done: (amt: string, n: number) => `Done! ${amt} went to ${n} campaigns in one transaction. Each one has a public receipt.`,
    faucetBtn: "Get 500 test dollars",
    faucetDone: "Added 500 test dollars and a little SOL for fees. Press the donate button above again.",
    cancelled: "You cancelled the transaction in your wallet.",
    fab: "Ask where to give",
  },
  tr: {
    hello: "Merhaba! Neyi önemsediğini ve bütçeni yaz. Örnek kampanyalar arasında (test parası) bir dağılım önereyim, cüzdanında tek seferde onaylarsın.",
    title: "Bağış asistanı",
    sub: "Sadece önerir. Onay senin cüzdanında.",
    starters: ["100 dolarım var, en çok ihtiyaç olan yere gitsin.", "Çocukların eğitimi ve hayvanlar için 60 dolar", "Depremzede ailelere 250 dolarla yardım etmek istiyorum"],
    placeholder: "ör. deprem ve ağaçlar için 80 dolar",
    send: "Gönder",
    thinking: "Düşünüyorum…",
    donate: (amt: string) => `${amt} bağışla · tek onay`,
    connect: "Bağış için cüzdanı bağla",
    byClaude: "Claude tarafından planlandı.",
    byGemini: "Gemini tarafından planlandı.",
    byRules: "Kural motoru tarafından planlandı.",
    nothing: "Sen imzalamadan hiçbir şey hareket etmez.",
    done: (amt: string, n: number) => `Tamam! ${amt} tek işlemle ${n} kampanyaya gitti. Her birinin herkese açık makbuzu var.`,
    faucetBtn: "500 test doları al",
    faucetDone: "500 test doları ve ücretler için biraz SOL eklendi. Yukarıdaki bağış butonuna tekrar bas.",
    cancelled: "İşlemi cüzdanında iptal ettin.",
    fab: "Nereye bağış yapayım?",
  },
};
