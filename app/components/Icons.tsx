// Small inline line icons (stroke = currentColor).
const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export const IconHome = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M3 10.5 12 3l9 7.5" /><path d="M5 9.5V21h14V9.5" /><path d="M10 21v-6h4v6" /></svg>
);
export const IconHeart = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M12 20s-7-4.4-9-9a4.8 4.8 0 0 1 9-3 4.8 4.8 0 0 1 9 3c-2 4.6-9 9-9 9Z" /></svg>
);
export const IconLedger = () => (
  <svg viewBox="0 0 24 24" {...P}><rect x="4" y="3" width="16" height="18" rx="2.5" /><path d="M8 8h8M8 12h8M8 16h5" /></svg>
);
export const IconShield = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m9 12 2 2 4-4" /></svg>
);
export const IconSearch = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" {...P}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
);
export const IconMoon = () => (
  <svg viewBox="0 0 24 24" width="19" height="19" {...P}><path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z" /></svg>
);
export const IconSun = () => (
  <svg viewBox="0 0 24 24" width="19" height="19" {...P}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>
);
export const LogoMark = ({ size = 20 }: { size?: number }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="#b4592a" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 13c3-1 5-4 6-8 1 3 3 5 6 5-1 5-5 9-10 9" />
    <path d="M14 10c2 0 4 1 6 3-3 0-5 1-6 4" />
  </svg>
);
export const IconMoonStar = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M19 15.5A8 8 0 1 1 10.5 4a6.5 6.5 0 0 0 8.5 11.5Z" /><path d="m17 4 .8 1.7L19.5 6.5l-1.7.8L17 9l-.8-1.7-1.7-.8 1.7-.8Z" /></svg>
);
const Q = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
export const IconWallet = () => (
  <svg viewBox="0 0 24 24" {...Q}><rect x="3" y="6" width="18" height="14" rx="3" /><path d="M16 13h2M3 9h15a3 3 0 0 0-3-3H7" /></svg>
);
export const IconMedal = () => (
  <svg viewBox="0 0 24 24" {...Q}><circle cx="12" cy="14" r="6" /><path d="m8.5 9.2-3-6.2h4l2.5 5M15.5 9.2l3-6.2h-4L12 8" /><path d="m12 11.5.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3Z" /></svg>
);
export const IconPen = () => (
  <svg viewBox="0 0 24 24" {...Q}><path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></svg>
);
export const IconSpark = () => (
  <svg viewBox="0 0 24 24" {...Q}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></svg>
);
export const IconPlay = () => (
  <svg viewBox="0 0 24 24" {...Q}><circle cx="12" cy="12" r="9" /><path d="m10 8.5 5.5 3.5-5.5 3.5Z" /></svg>
);
export const IconBox = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5Z" /><path d="M3 7.5 12 12l9-4.5M12 12v9" /></svg>
);
export const IconDepot = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M3 21V9l9-5 9 5v12" /><path d="M7 21v-8h10v8M7 17h10" /></svg>
);
export const IconRoute = () => (
  <svg viewBox="0 0 24 24" {...P}><circle cx="6" cy="19" r="2.2" /><circle cx="18" cy="5" r="2.2" /><path d="M8.2 19H15a3.5 3.5 0 0 0 0-7H9a3.5 3.5 0 0 1 0-7h6.8" /></svg>
);
export const IconFileCheck = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8Z" /><path d="M14 3v5h5M9 14.5l2 2 4-4" /></svg>
);
export const IconBuilding = () => (
  <svg viewBox="0 0 24 24" {...P}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M9 7h1M14 7h1M9 11h1M14 11h1M9 15h1M14 15h1M10 21v-3h4v3" /></svg>
);
export const IconPhone = () => (
  <svg viewBox="0 0 24 24" {...P}><rect x="6.5" y="2.5" width="11" height="19" rx="2.5" /><path d="M10.5 18.5h3" /></svg>
);
export const IconCalc = () => (
  <svg viewBox="0 0 24 24" {...P}><rect x="5" y="3" width="14" height="18" rx="2.5" /><path d="M8 7h8M8.5 12h.01M12 12h.01M15.5 12h.01M8.5 16h.01M12 16h.01M15.5 16h.01" /></svg>
);
export const IconCart = () => (
  <svg viewBox="0 0 24 24" {...P}><path d="M3 4h2l2.4 11h10.2L20 8H6.2" /><circle cx="9" cy="19.5" r="1.4" /><circle cx="17" cy="19.5" r="1.4" /></svg>
);
