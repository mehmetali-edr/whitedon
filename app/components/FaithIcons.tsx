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

/** Detailed building silhouette per tradition: gold emblem in the ring, dark backlit skyline in the panel. */
export function FaithEmblem({ k, className, gold = true }: { k: string; className?: string; gold?: boolean }) {
  const g = `fe-${k}-${gold ? "g" : "s"}`;
  const fill = gold ? `url(#${g})` : "currentColor";
  // minaret / tower helper: shaft, balcony, cap and finial
  const minaret = (x: number, top: number, w = 5) => (
    <g key={x}>
      <rect x={x} y={top + 10} width={w} height={86 - top - 10} />
      <rect x={x - 1.4} y={top + 22} width={w + 2.8} height={2.4} rx="1" />
      <rect x={x - 1} y={top + 40} width={w + 2} height={2} rx="1" />
      <path d={`M${x - 0.6} ${top + 10}h${w + 1.2}l-${(w + 1.2) / 2} -10Z`} />
      <rect x={x + w / 2 - 0.4} y={top - 4} width="0.8" height="4" />
    </g>
  );
  return (
    <svg viewBox="0 0 160 90" className={className} aria-hidden>
      {gold && <Gold id={g} />}
      <g fill={fill} fillRule="evenodd">
        {k === "islam" && (
          <>
            {/* central dome with crescent finial */}
            <path d="M52 52c0-17 12.5-29 28-29s28 12 28 29Z" />
            <rect x="79.3" y="12" width="1.4" height="11" />
            <path d="M80 6.5a3.2 3.2 0 1 0 0 6.4 2.6 2.6 0 1 1 0-6.4Z" />
            {/* half domes */}
            <path d="M36 60c0-9 7-16 16-16s16 7 16 16Z" />
            <path d="M92 60c0-9 7-16 16-16s16 7 16 16Z" />
            {/* prayer hall with arched windows */}
            <path d="M30 60h100v26H30Z M42 86v-11a4 4 0 0 1 8 0v11Z M60 86v-13a5 5 0 0 1 10 0v13Z M75 86v-15a5 5 0 0 1 10 0v15Z M90 86v-13a5 5 0 0 1 10 0v13Z M110 86v-11a4 4 0 0 1 8 0v11Z" />
            <rect x="48" y="50" width="64" height="10" />
            {[16, 139].map((x) => minaret(x, 14, 5))}
            {[32, 123].map((x) => minaret(x, 30, 4))}
          </>
        )}
        {k === "christianity" && (
          <>
            {/* bell tower with spire and cross */}
            <path d="M74 8h2v5h4v2h-4v6h-2v-6h-4v-2h4Z" />
            <path d="M75 20l9 24H66Z" />
            <path d="M66 44h18v42H66Z M71 86V74a4 4 0 0 1 8 0v12Z M72 58a3 3 0 1 1 6 0v6h-6Z" />
            {/* nave with rose window */}
            <path d="M84 50l22-18 22 18v36H84Z M106 46a6 6 0 1 0 0 12 6 6 0 0 0 0-12Z M100 86V72a6 6 0 0 1 12 0v14Z" />
            {/* side chapels */}
            <path d="M30 60l14-12 14 12v26H30Z M40 86V76a4 4 0 0 1 8 0v10Z" />
            <path d="M58 64h8v22h-8Z" />
            <path d="M128 64l10-8 10 8v22h-20Z" />
            <path d="M43 40h2v3h3v2h-3v4h-2v-4h-3v-2h3Z" />
          </>
        )}
        {k === "judaism" && (
          <>
            {/* domed synagogue with Star of David window */}
            <path d="M44 48c0-16 16-28 36-28s36 12 36 28Z M80 26.5l6 10.4H74Z M80 41.5l-6-10.4h12Z" />
            <rect x="78.8" y="10" width="2.4" height="10" />
            <path d="M40 48h80v38H40Z M50 86V70a5 5 0 0 1 10 0v16Z M65 86V66a6 6 0 0 1 12 0v20Z M83 86V66a6 6 0 0 1 12 0v20Z M100 86V70a5 5 0 0 1 10 0v16Z" />
            {/* twin towers */}
            <path d="M22 40h18v46H22Z M28 86V74a3 3 0 0 1 6 0v12Z M27 52h8v8h-8Z" />
            <path d="M120 40h18v46H120Z M126 86V74a3 3 0 0 1 6 0v12Z M125 52h8v8h-8Z" />
            <path d="M20 40c0-6 4.5-10 11-10s11 4 11 10Z" />
            <path d="M118 40c0-6 4.5-10 11-10s11 4 11 10Z" />
          </>
        )}
        {k === "sikhism" && (
          <>
            {/* gurdwara: fluted central dome with kalash, chhatris, Nishan Sahib */}
            <path d="M56 50c0-14 10.7-25 24-25s24 11 24 25Z" />
            <path d="M77 25c0-4 1.4-7 3-9 1.6 2 3 5 3 9Z" />
            <rect x="79.2" y="8" width="1.6" height="8" />
            <path d="M46 50h68v36H46Z M56 86V70a5 5 0 0 1 10 0v16Z M75 86V66a5 5 0 0 1 10 0v20Z M94 86V70a5 5 0 0 1 10 0v16Z M54 56h52v4H54Z" />
            {[40, 112].map((x) => (
              <g key={x}>
                <path d={`M${x - 7} 52c0-5 3.1-9 7-9s7 4 7 9Z`} />
                <rect x={x - 6} y="52" width="12" height="34" />
                <rect x={x - 0.5} y="38" width="1" height="5" />
              </g>
            ))}
            <path d="M18 66h22v20H18Z M120 66h22v20H120Z" />
            <rect x="150" y="4" width="2.2" height="82" />
            <path d="M152.2 5l7.8 4.5-7.8 4.5Z" />
          </>
        )}
        {k === "dharmic" && (
          <>
            {/* stupa with harmika and stacked umbrellas, flanked by tiered pagoda roofs */}
            <rect x="79.3" y="2" width="1.4" height="8" />
            <path d="M76 12h8l-1 3h-6Z M74.5 16h11l-1 3h-9Z M73 20h14l-1 3H74Z" />
            <path d="M72 24h16v6H72Z" />
            <path d="M54 52c0-14 11.6-22 26-22s26 8 26 22Z" />
            <path d="M48 52h64v6H48Z" />
            <path d="M44 58h72l4 28H40Z M74 86V74a6 6 0 0 1 12 0v12Z" />
            {[24, 136].map((x) => (
              <g key={x}>
                <path d={`M${x - 14} 58h28l-6-6h-16Z M${x - 11} 50h22l-5-5h-12Z M${x - 8} 43h16l-4-4h-8Z`} />
                <rect x={x - 0.6} y="32" width="1.2" height="7" />
                <path d={`M${x - 10} 58h20v28h-20Z`} />
              </g>
            ))}
          </>
        )}
      </g>
    </svg>
  );
}
