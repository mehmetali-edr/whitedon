"use client";
// The display currency the person chose (kept in this browser) and today's rate for it.
import { useEffect, useState } from "react";
import { CURRENCY_KEY, snapOf, type Currency, type FxTable } from "./currency";

let table: Promise<FxTable | null> | null = null;
const load = () => (table ??= fetch("/api/fx", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.rates ? j : null)).catch(() => null));

export function useFx() {
  const [cur, setCur] = useState<Currency>("USD");
  const [t, setT] = useState<FxTable | null>(null);
  useEffect(() => {
    const c = localStorage.getItem(CURRENCY_KEY) as Currency | null;
    if (c) setCur(c);
    load().then(setT);
  }, []);
  const choose = (c: Currency) => { localStorage.setItem(CURRENCY_KEY, c); setCur(c); };
  return { currency: cur, choose, table: t, snap: snapOf(t, cur), missing: cur !== "USD" && !snapOf(t, cur) };
}
