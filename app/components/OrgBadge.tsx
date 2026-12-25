"use client";
// Organization badge. "Verified" is only for a real organization the desk approved; the demo's own
// organizations are labelled as fictional samples, with no licence or authority.
import Link from "next/link";
import { explorer } from "@/lib/chain";
import { canTakeGifts } from "@/lib/orgTypes";
import { useOrgs } from "@/lib/useOrgs";
import { Glyph } from "./Glyph";

export function OrgBadge({ name, light = false }: { name: string; light?: boolean }) {
  const data = useOrgs();
  if (!data) return null;
  const o = data.orgs[name];
  const color = light ? "#f3c98a" : undefined;
  if (o?.status === "sample") return <span className="org-badge" style={{ color }}>Sample organization (fictional)</span>;
  if (o?.status === "verified")
    return (
      <span className="org-badge ok" style={{ color }}>
        ✓ Verified organization · licence {o.licenseNo}
        {o.verifyTx && <> · <a className="x" href={explorer("tx", o.verifyTx)} target="_blank" rel="noreferrer" style={{ color }}>signed approval</a></>}
      </span>
    );
  return (
    <span className="org-badge warn" style={{ color }}>
      <Glyph name={o?.status === "pending" ? "hourglass" : "alert"} size={13} /> {o?.status === "pending" ? "Verification pending" : "Not verified yet"} · donations open after approval · <Link className="x" href="/org" style={{ color }}>for charities</Link>
    </span>
  );
}

/** True when its campaigns can take (test) gifts: approved, or a sample; null while loading. */
export function useCanGive(name: string | undefined) {
  const data = useOrgs();
  if (!data || !name) return null;
  return canTakeGifts(data.orgs, name);
}
