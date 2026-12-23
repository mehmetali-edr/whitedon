import { Glyph } from "./Glyph";
// Role icons for the three vault signers and a small 2-of-3 flow diagram.
export const SIGNER_THEME = [
  { tint: "#c97a3a", tag: "Confirms delivery on site" },
  { tint: "#3d72b8", tag: "Checks prices and books" },
  { tint: "#3f8a5c", tag: "Speaks for the people served" },
];

const Gold = ({ id }: { id: string }) => (
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#fbe3b8" />
      <stop offset="0.5" stopColor="#eab06a" />
      <stop offset="1" stopColor="#c2743a" />
    </linearGradient>
  </defs>
);

export function SignerIcon({ i, size = 56 }: { i: number; size?: number }) {
  const g = `si-${i}-${size}`;
  const f = `url(#${g})`;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className="signer-icon" aria-hidden>
      <Gold id={g} />
      {i === 0 && (
        <g fill={f} fillRule="evenodd">
          {/* clipboard with check + parcel */}
          <path d="M14 10h24a3 3 0 0 1 3 3v34a3 3 0 0 1-3 3H14a3 3 0 0 1-3-3V13a3 3 0 0 1 3-3Zm3 7v4h18v-4Zm0 8v3h18v-3Zm0 7v3h12v-3Z" />
          <path d="M20 6h12a2 2 0 0 1 2 2v4H18V8a2 2 0 0 1 2-2Z" />
          <path d="M36 34l14-6 12 6v16l-12 6-14-6Z M50 34v20 M36 34l14 6 12-6" fill={f} />
          <path d="M42 40l6 2.6" stroke="#3a1d10" strokeOpacity=".5" strokeWidth="1.4" fill="none" />
        </g>
      )}
      {i === 1 && (
        <g fill={f} fillRule="evenodd">
          {/* calculator + receipt */}
          <path d="M8 8h24a3 3 0 0 1 3 3v40a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V11a3 3 0 0 1 3-3Zm3 5v10h18V13Zm0 15v5h5v-5Zm7.5 0v5h5v-5Zm7.5 0v5h5v-5Zm-15 8v5h5v-5Zm7.5 0v5h5v-5Zm7.5 0v12h5V36Zm-15 8v5h12.5v-5Z" />
          <path d="M38 14h20v40l-3.3-2.5-3.4 2.5-3.3-2.5-3.4 2.5-3.3-2.5L38 54Zm4 6v2.5h12V20Zm0 7v2.5h12V27Zm0 7v2.5h8V34Z" />
        </g>
      )}
      {i === 2 && (
        <g fill={f}>
          {/* three people */}
          <circle cx="32" cy="16" r="7" />
          <path d="M19 46c0-9 5.8-15 13-15s13 6 13 15Z" />
          <circle cx="14" cy="24" r="5.5" opacity=".85" />
          <path d="M3 50c0-7 4.6-12 11-12 3 0 5.6 1 7.4 2.8C18.6 43.6 17 46.6 17 50Z" opacity=".85" />
          <circle cx="50" cy="24" r="5.5" opacity=".85" />
          <path d="M61 50c0-7-4.6-12-11-12-3 0-5.6 1-7.4 2.8 2.8 2.8 4.4 5.8 4.4 9.2Z" opacity=".85" />
        </g>
      )}
    </svg>
  );
}

/** Three signers → 2 of 3 (all 3 when held) → vault → supplier. */
export function MultisigFlow() {
  return (
    <div className="msig" aria-label="Two of three signers release a payment from the vault to the supplier">
      <div className="msig-signers">
        {[0, 1, 2].map((i) => (
          <span key={i} className="msig-dot" style={{ ["--tint" as string]: SIGNER_THEME[i].tint }}>
            <SignerIcon i={i} size={30} />
          </span>
        ))}
      </div>
      <span className="msig-arrow" aria-hidden />
      <span className="msig-rule">
        <b>2 of 3</b>
        <small>all 3 if AI holds</small>
      </span>
      <span className="msig-arrow" aria-hidden />
      <span className="msig-node"><Glyph name="lock" size={14} /> Vault</span>
      <span className="msig-arrow" aria-hidden />
      <span className="msig-node"><Glyph name="box" size={14} /> Supplier</span>
      <span className="msig-veto"><Glyph name="hand" size={14} /> Any one signer can veto</span>
    </div>
  );
}
