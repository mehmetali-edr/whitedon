"use client";
// The public zakat eligibility reviews (GET /api/zakat-review), fetched once per page load.
import { useEffect, useState } from "react";
import type { ZakatReview } from "./zakatLabel";

let cache: Promise<ZakatReview[]> | null = null;
export function useZakatReviews(): ZakatReview[] {
  const [list, setList] = useState<ZakatReview[]>([]);
  useEffect(() => {
    cache ??= fetch("/api/zakat-review", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.reviews ?? []) as ZakatReview[]).catch(() => []);
    let live = true;
    cache.then((l) => live && setList(l));
    return () => { live = false; };
  }, []);
  return list;
}
