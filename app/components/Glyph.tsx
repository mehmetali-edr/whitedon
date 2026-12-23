// One stroke-icon family for the whole site (replaces emoji used as icons). 24px grid, 1.8 stroke,
// round caps, currentColor, so icons take the text colour in light and dark themes.
import type { ReactNode } from "react";

const P: Record<string, ReactNode> = {
  bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5v-15Z" /><path d="M4 20.5A2.5 2.5 0 0 1 6.5 18H20v3H6.5" /></>,
  mosque: <><path d="M12 3c-1.5 2-5 3.2-5 6.5V11h10V9.5C17 6.2 13.5 5 12 3Z" /><path d="M4 21V11M20 21V11M3 11h2M19 11h2M6 21V13h12v8M10 21v-3.5a2 2 0 0 1 4 0V21M3 21h18" /></>,
  paw: <><circle cx="7" cy="10" r="1.7" /><circle cx="10.5" cy="6.5" r="1.7" /><circle cx="14.5" cy="6.5" r="1.7" /><circle cx="18" cy="10" r="1.7" /><path d="M12.5 12c-2.6 0-5 3.4-5 5.5 0 1.6 1.4 2.5 2.7 2.1.8-.2 1.5-.5 2.3-.5s1.5.3 2.3.5c1.3.4 2.7-.5 2.7-2.1 0-2.1-2.4-5.5-5-5.5Z" /></>,
  sprout: <><path d="M12 21v-9" /><path d="M12 12c0-4 2.5-6.5 7-6.5 0 4.2-2.6 6.5-7 6.5Z" /><path d="M12 14.5c0-3.3-2.2-5.5-6.5-5.5 0 3.6 2.4 5.5 6.5 5.5Z" /></>,
  cap: <><path d="m2.5 9.5 9.5-4.5 9.5 4.5-9.5 4.5-9.5-4.5Z" /><path d="M6.5 11.5v4c0 1.4 2.5 3 5.5 3s5.5-1.6 5.5-3v-4M21.5 9.5v5" /></>,
  receipt: <><path d="M6 3h12v18l-2-1.3-2 1.3-2-1.3-2 1.3-2-1.3L6 21V3Z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  camera: <><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4V8Z" /><circle cx="12" cy="13.2" r="3.3" /></>,
  shield: <path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" />,
  shieldCheck: <><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6L12 3Z" /><path d="m9 12 2 2 4-4" /></>,
  box: <><path d="m3.5 7.5 8.5-4.5 8.5 4.5v9L12 21l-8.5-4.5v-9Z" /><path d="m3.5 7.5 8.5 4.5 8.5-4.5M12 12v9" /></>,
  lock: <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" /></>,
  hourglass: <><path d="M6.5 3h11M6.5 21h11" /><path d="M7.5 3c0 4.5 4.5 5.5 4.5 9s-4.5 4.5-4.5 9M16.5 3c0 4.5-4.5 5.5-4.5 9s4.5 4.5 4.5 9" /></>,
  alert: <><path d="M12 4 2.8 19.5h18.4L12 4Z" /><path d="M12 10v4.5M12 17.3v.2" /></>,
  phone: <><rect x="7" y="2.5" width="10" height="19" rx="2.2" /><path d="M11 18.5h2" /></>,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  chart: <><path d="M4 20h16" /><path d="m5 15 4.5-4.5 3.5 3 6-6.5" /><path d="M15 7h4v4" /></>,
  download: <><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5" /><path d="M5 19.5h14" /></>,
  forward: <><path d="m4 6 7 6-7 6V6ZM12.5 6l7 6-7 6V6Z" /></>,
  play: <path d="M7 4.5v15l12-7.5L7 4.5Z" />,
  pin: <><path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  heart: <path d="M12 20s-7.5-4.6-9.2-9.6C1.6 6.8 4 3.5 7.4 3.5c2 0 3.5 1.1 4.6 2.7 1.1-1.6 2.6-2.7 4.6-2.7 3.4 0 5.8 3.3 4.6 6.9C19.5 15.4 12 20 12 20Z" />,
  stop: <><path d="M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2L8.2 3Z" /><path d="M8.5 12h7" /></>,
  pen: <><path d="M4 20h4L19.5 8.5a2.8 2.8 0 0 0-4-4L4 16v4Z" /><path d="m13.5 6.5 4 4" /></>,
  check: <><circle cx="12" cy="12" r="9" /><path d="m8 12.2 2.8 2.8L16.2 9.5" /></>,
  ban: <><circle cx="12" cy="12" r="9" /><path d="m5.7 5.7 12.6 12.6" /></>,
  hand: <><path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V11M11 10.5V4.5a1.5 1.5 0 0 1 3 0v6M14 10.5V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7-2.6 0-4.3-1.3-5.6-3.4L3.3 15a1.5 1.5 0 0 1 2.4-1.8L8 15.5" /></>,
  handshake: <><path d="m3 12 4-4 3 1 3-2 3 1 5 4" /><path d="m3 12 6 6c.8.8 2 .8 2.8 0l5.7-5.7" /><path d="m10 15 2 2M12.5 12.5l2 2" /></>,
  wave: <path d="M2.5 12c1.6-3 3.2-3 4.8 0s3.2 3 4.7 0 3.2-3 4.8 0 3.1 3 4.7 0" />,
  water: <><path d="M3 9c1.5 1.3 3 1.3 4.5 0S10.5 7.7 12 9s3 1.3 4.5 0 3-1.3 4.5 0" /><path d="M3 14c1.5 1.3 3 1.3 4.5 0s3-1.3 4.5 0 3 1.3 4.5 0 3-1.3 4.5 0M3 19c1.5 1.3 3 1.3 4.5 0s3-1.3 4.5 0 3 1.3 4.5 0 3-1.3 4.5 0" /></>,
  cyclone: <><path d="M20 7.5C17 4 9.5 3.5 6 7.5" /><path d="M4 16.5c3 3.5 10.5 4 14 0" /><circle cx="12" cy="12" r="3.5" /></>,
};
export type GlyphName = keyof typeof P;

export function Glyph({ name, size = 16, label, className = "" }: { name: GlyphName | string; size?: number; label?: string; className?: string }) {
  return (
    <svg className={`glyph ${className}`} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8}
      strokeLinecap="round" strokeLinejoin="round" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {P[name] ?? P.check}
    </svg>
  );
}

/** Icon for a campaign category key (lib/catalog.ts CATEGORIES). */
export const CAT_GLYPH: Record<string, GlyphName> = { disaster: "bolt", education: "book", mosque: "mosque", animals: "paw", trees: "sprout", scholarship: "cap" };
export function CatGlyph({ k, size = 14 }: { k: string; size?: number }) {
  return <Glyph name={CAT_GLYPH[k] ?? "heart"} size={size} />;
}
