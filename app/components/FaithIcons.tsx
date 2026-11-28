// Gold, line-and-fill symbols for the faith-based giving picker.
// Hand-drawn SVG (no images) so they stay crisp and light.

const Gold = ({ id }: { id: string }) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#fbe3b8" />
      <stop offset="0.5" stopColor="#eab06a" />
      <stop offset="1" stopColor="#c2743a" />
    </linearGradient>
  </defs>
);

/** Small symbol shown in the selector pill. */
export function FaithSymbol({ k, size = 44 }: { k: string; size?: number }) {
  const g = `fg-${k}`;
  const fill = `url(#${g})`;
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} className="faith-svg" aria-hidden>
      <Gold id={g} />
      {k === "islam" && (
        <>
          <mask id={`${g}-m`}>
            <rect width="48" height="48" fill="#000" />
            <circle cx="21" cy="24" r="16" fill="#fff" />
            <circle cx="27.5" cy="21" r="13.5" fill="#000" />
          </mask>
          <rect width="48" height="48" fill={fill} mask={`url(#${g}-m)`} />
          <path d="m36 15 1.6 4.3 4.6.2-3.6 2.9 1.2 4.4-3.8-2.5-3.8 2.5 1.2-4.4-3.6-2.9 4.6-.2Z" fill={fill} />
        </>
      )}
      {k === "christianity" && <path d="M21 5h6v11h11v6H27v21h-6V22H10v-6h11Z" fill={fill} />}
      {k === "judaism" && (
        <g fill="none" stroke={fill} strokeWidth="3.2" strokeLinejoin="round">
          <path d="M24 5 41 34H7Z" />
          <path d="M24 43 7 14h34Z" />
        </g>
      )}
      {k === "sikhism" && (
        <g fill={fill}>
          {/* khanda: double-edged sword, chakkar ring and two kirpans */}
          <path d="M24 3c1.6 2.2 2.4 4.5 2.4 7v22.5L24 37l-2.4-4.5V10c0-2.5.8-4.8 2.4-7Z" />
          <path d="M24 13.5a10.5 10.5 0 1 1 0 21 10.5 10.5 0 0 1 0-21Zm0 3.4a7.1 7.1 0 1 0 0 14.2 7.1 7.1 0 0 0 0-14.2Z" fillRule="evenodd" />
          <path d="M14 14.5c-6.5 6-6.3 16.5 2.4 22.6l1.6 3.4-3.8 1.6 1-2.6C6 33.8 5.6 21.3 14 14.5Z" />
          <path d="M34 14.5c6.5 6 6.3 16.5-2.4 22.6l-1.6 3.4 3.8 1.6-1-2.6C42 33.8 42.4 21.3 34 14.5Z" />
          <rect x="21.5" y="38" width="5" height="6" rx="1.5" />
        </g>
      )}
      {k === "dharmic" && (
        <g fill={fill}>
          {/* lotus */}
          <path d="M24 9c3.6 4.2 5.4 8.6 5.4 13.2S27.6 30.6 24 34c-3.6-3.4-5.4-7.2-5.4-11.8S20.4 13.2 24 9Z" />
          <path d="M11.5 15.5c5 1.2 8.6 4.2 10.4 9 1.4 3.6 1.4 6.8.4 9.5-4.4-.6-8-3.1-10-7.4-1.6-3.4-1.9-7.1-.8-11.1Z" opacity=".9" />
          <path d="M36.5 15.5c-5 1.2-8.6 4.2-10.4 9-1.4 3.6-1.4 6.8-.4 9.5 4.4-.6 8-3.1 10-7.4 1.6-3.4 1.9-7.1.8-11.1Z" opacity=".9" />
          <path d="M4 25.5c5-.6 9.4.8 13 4.2 1.8 1.7 3 3.4 3.6 5-4.6 1.4-9 .9-12.6-1.6C5.6 31.4 4.2 28.8 4 25.5Z" opacity=".75" />
          <path d="M44 25.5c-5-.6-9.4.8-13 4.2-1.8 1.7-3 3.4-3.6 5 4.6 1.4 9 .9 12.6-1.6 2.4-1.7 3.8-4.3 4-7.6Z" opacity=".75" />
          <path d="M8 38h32c-2.4 2.8-6.8 4.2-16 4.2S10.4 40.8 8 38Z" />
        </g>
      )}
    </svg>
  );
}

/** Building emblem for the detail panel (also reused, large and faint, as a skyline). */
export function FaithEmblem({ k, className, gold = true }: { k: string; className?: string; gold?: boolean }) {
  const g = `fe-${k}-${gold ? "g" : "s"}`;
  const fill = gold ? `url(#${g})` : "currentColor";
  return (
    <svg viewBox="0 0 120 80" className={className} aria-hidden>
      {gold && <Gold id={g} />}
      <g fill={fill}>
        {k === "islam" && (
          <>
            <path d="M38 50c0-12 10-21 22-21s22 9 22 21Z" />
            <path d="M58 22h4v8h-4z" /><circle cx="60" cy="20" r="2.2" />
            <rect x="34" y="50" width="52" height="22" />
            <rect x="16" y="30" width="5" height="42" /><path d="M15 30h7l-3.5-9Z" />
            <rect x="99" y="30" width="5" height="42" /><path d="M98 30h7l-3.5-9Z" />
            <path d="M24 56c0-6 4-10 9-10s9 4 9 10Z" /><rect x="24" y="56" width="18" height="16" />
            <path d="M78 56c0-6 4-10 9-10s9 4 9 10Z" /><rect x="78" y="56" width="18" height="16" />
          </>
        )}
        {k === "christianity" && (
          <>
            <path d="M58 6h4v8h6v4h-6v8h-4v-8h-6v-4h6Z" />
            <path d="M42 46 60 26l18 20Z" /><rect x="44" y="46" width="32" height="26" />
            <rect x="26" y="40" width="18" height="32" /><path d="M26 40l9-12 9 12Z" />
            <rect x="76" y="40" width="18" height="32" /><path d="M76 40l9-12 9 12Z" />
          </>
        )}
        {k === "judaism" && (
          <>
            <path d="M30 40c0-12 13.4-22 30-22s30 10 30 22Z" />
            <rect x="26" y="40" width="68" height="32" />
            <path d="M60 22l4.2 7.3H55.8Zm0 12-4.2-7.3h8.4Z" fill={gold ? "#2a1410" : "rgba(0,0,0,.4)"} />
            <rect x="14" y="48" width="12" height="24" /><rect x="94" y="48" width="12" height="24" />
          </>
        )}
        {k === "sikhism" && (
          <>
            <path d="M40 46c0-11 9-20 20-20s20 9 20 20Z" /><path d="M59 14h2v12h-2z" /><circle cx="60" cy="13" r="2.4" />
            <rect x="34" y="46" width="52" height="26" />
            <path d="M18 54c0-5 3.6-9 8-9s8 4 8 9Z" /><rect x="18" y="54" width="16" height="18" />
            <path d="M86 54c0-5 3.6-9 8-9s8 4 8 9Z" /><rect x="86" y="54" width="16" height="18" />
            {/* Nishan Sahib: the tall flagpole that marks every gurdwara */}
            <rect x="110" y="6" width="2.2" height="66" /><path d="M112.2 7l7.8 4-7.8 4Z" />
          </>
        )}
        {k === "dharmic" && (
          <>
            {/* stupa / temple */}
            <path d="M60 6l3 10h-6Z" /><rect x="57" y="16" width="6" height="8" />
            <path d="M42 40c0-9 8-16 18-16s18 7 18 16Z" />
            <rect x="38" y="40" width="44" height="6" />
            <path d="M30 72l6-26h48l6 26Z" />
            <path d="M12 72l5-16h14l5 16Z" /><path d="M84 72l5-16h14l5 16Z" />
          </>
        )}
      </g>
    </svg>
  );
}
