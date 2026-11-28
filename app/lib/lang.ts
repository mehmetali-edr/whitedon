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
  // The page itself is English; agent text must match what the reader sees.
  // So follow the browser's translation both ways (TR when the page is
  // translated to Turkish, back to EN when translation is turned off), and
  // start in English otherwise. A manual pick still works for the session.
  localStorage.removeItem(KEY);
  const h = document.documentElement;
  let last = h.lang;
  const sync = () => {
    const tr = h.lang?.toLowerCase().startsWith("tr");
    if (tr && lang !== "tr") setLang("tr");
    if (!tr && last?.toLowerCase().startsWith("tr") && lang !== "en") setLang("en");
    last = h.lang;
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
