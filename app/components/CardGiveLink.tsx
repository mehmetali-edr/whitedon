"use client";
// "Give by card in dirhams (test)": shown only where card payments are open and for the campaigns they take.
import { useEffect, useState } from "react";
import Link from "next/link";

export default function CardGiveLink({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    fetch("/api/payments/status", { cache: "no-store" }).then((r) => r.json()).then((j) => setOpen(!!j.enabled && (j.campaigns ?? []).includes(slug)), () => setOpen(false));
  }, [slug]);
  if (!open) return null;
  return <Link className="note x" href="/pay-card">No wallet? Give by card in dirhams (test, no real money) →</Link>;
}
