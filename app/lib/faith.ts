// Faith-based giving traditions. `kind` is written on chain with each gift
// (program: 1 zakat, 2 tithe, 3 tzedakah, 4 dasvandh, 5 dana). Only zakat has
// an on-chain eligibility rule; the others are labelled so donors and
// communities can see them, and are open to every cause.
// Descriptions are short, general summaries, not religious rulings.

export type Tradition = {
  key: string;
  kind: number;
  faith: { en: string; tr: string };
  practice: { en: string; tr: string };
  /** fraction of income, null = voluntary (no fixed rate) */
  rate: number | null;
  symbol: string;
  about: { en: string; tr: string };
  /** campaign categories this tradition's giving is commonly directed to (shown first) */
  suggested: number[];
};

export const TRADITIONS: Tradition[] = [
  {
    key: "islam",
    kind: 1,
    faith: { en: "Islam", tr: "İslam" },
    practice: { en: "Zakat", tr: "Zekât" },
    rate: 0.025,
    symbol: "☪",
    about: {
      en: "2.5% of wealth held above the nisab for a lunar year, given to eligible recipients. WhiteDon records each campaign's zakat category on chain; the sample campaigns are not reviewed.",
      tr: "Nisap üzerindeki ve üzerinden bir kameri yıl geçen varlığın %2,5'i, hak sahiplerine verilir. WhiteDon her kampanyanın zekât kategorisini zincire kaydeder; örnek kampanyalar incelenmemiştir.",
    },
    suggested: [0, 5],
  },
  {
    key: "christianity",
    kind: 2,
    faith: { en: "Christianity", tr: "Hristiyanlık" },
    practice: { en: "Tithe", tr: "Ondalık (tithe)" },
    rate: 0.1,
    symbol: "✝",
    about: {
      en: "Traditionally a tenth of one's income, offered for the church and for those in need. Many give more or less as conscience leads.",
      tr: "Geleneksel olarak gelirin onda biri; kilise ve ihtiyaç sahipleri için verilir. Pek çok kişi vicdanına göre daha az ya da fazla verir.",
    },
    suggested: [0, 1, 3],
  },
  {
    key: "judaism",
    kind: 3,
    faith: { en: "Judaism", tr: "Yahudilik" },
    practice: { en: "Tzedakah · Ma'aser", tr: "Tzedakah · Ma'aser" },
    rate: 0.1,
    symbol: "✡",
    about: {
      en: "Tzedakah means justice: giving is a duty. Ma'aser customarily sets aside a tenth of income for charity.",
      tr: "Tzedakah adalet demektir: vermek bir yükümlülüktür. Ma'aser geleneğinde gelirin onda biri hayır için ayrılır.",
    },
    suggested: [0, 5, 1],
  },
  {
    key: "sikhism",
    kind: 4,
    faith: { en: "Sikhism", tr: "Sihizm" },
    practice: { en: "Dasvandh", tr: "Dasvandh" },
    rate: 0.1,
    symbol: "☬",
    about: {
      en: "Dasvandh is giving a tenth of one's earnings for the common good, alongside seva, selfless service.",
      tr: "Dasvandh, kazancın onda birini toplumun iyiliği için vermektir; seva yani karşılıksız hizmetle birlikte anılır.",
    },
    suggested: [0, 1, 4],
  },
  {
    key: "dharmic",
    kind: 5,
    faith: { en: "Hinduism · Buddhism", tr: "Hinduizm · Budizm" },
    practice: { en: "Dāna", tr: "Dāna" },
    rate: null,
    symbol: "☸",
    about: {
      en: "Dāna is generosity given freely, without expecting anything back. There is no fixed amount: the intention matters most.",
      tr: "Dāna, karşılık beklemeden gönülden verilen cömertliktir. Sabit bir miktarı yoktur; niyet her şeydir.",
    },
    suggested: [3, 4, 0],
  },
];

export const KIND_LABEL: Record<number, { en: string; tr: string }> = {
  0: { en: "Gift", tr: "Bağış" },
  ...Object.fromEntries(TRADITIONS.map((t) => [t.kind, t.practice])),
};
