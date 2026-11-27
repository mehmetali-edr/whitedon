"use client";
// One site-wide language for agent-written text (assistant, campaign agent,
// AI Auditor). Static page text is handled by the browser's translator; this
// covers what the translator cannot reach: live messages and form values.
// Follows the browser translation automatically and remembers a manual pick.
import { useSyncExternalStore } from "react";
import type { Lang } from "./i18n";

const KEY = "whitedon-lang";
let lang: Lang = "en";
const subs = new Set<() => void>();
let started = false;

function emit() {
  subs.forEach((f) => f());
}
export function setLang(l: Lang) {
  lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {}
  emit();
}
function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  const saved = localStorage.getItem(KEY);
  if (saved === "tr" || saved === "en") lang = saved;
  const h = document.documentElement;
  const sync = () => {
    if (h.lang?.toLowerCase().startsWith("tr") && lang !== "tr") setLang("tr");
  };
  sync();
  new MutationObserver(sync).observe(h, { attributes: true, attributeFilter: ["lang"] });
}

export function useLang(): Lang {
  return useSyncExternalStore(
    (f) => {
      start();
      subs.add(f);
      return () => subs.delete(f);
    },
    () => lang,
    () => "en"
  );
}
