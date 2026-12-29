"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { CAMPAIGNS, CATEGORIES, SHOWCASE_IDS } from "@/lib/catalog";
import { IconMoon, IconMoonStar, IconSearch, IconSun, LogoMark } from "./Icons";

// the wallet adapter lives in the browser only; the placeholder keeps the bar from shifting
const HeaderBarWallet = dynamic(() => import("./HeaderBarWallet"), {
  ssr: false,
  loading: () => <span className="giving-wallet-pill" aria-hidden style={{ visibility: "hidden" }}><span className="gw-label">Connect</span></span>,
});

type Links = { href: string; label: string }[];

export default function GivingHeader({
  main,
  pro,
  wallet,
  dark,
  toggle,
}: {
  main: Links;
  pro: Links;
  wallet: ReactNode;
  dark: boolean;
  toggle: () => void;
}) {
  const path = usePathname();
  const menu = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const term = query.trim().toLowerCase();
  const results = CAMPAIGNS.filter(
    (m) =>
      SHOWCASE_IDS.includes(m.id) &&
      [m.title, m.org, m.location, CATEGORIES[m.category]?.label].join(" ").toLowerCase().includes(term),
  );

  useEffect(() => {
    menu.current?.close();
    setQuery("");
    setSearching(false);
  }, [path]);

  return (
    <header className="giving-head">
      <nav className="giving-width giving-nav" aria-label="Primary">
        <Link href="/" className="giving-logo">
          <LogoMark size={38} />
          WhiteDon
        </Link>
        <form
          role="search"
          action="/ledger"
          className={searching ? "giving-search expanded" : "giving-search"}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget)) setSearching(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              setSearching(false);
              field.current?.blur();
            }
          }}
        >
          <IconSearch />
          <input
            ref={field}
            name="q"
            placeholder="Discover campaigns"
            aria-label="Search campaigns, wallets and invoices"
            autoComplete="off"
            value={query}
            onClick={() => setSearching(true)}
            onFocus={() => setSearching(true)}
            onChange={(e) => {
              setQuery(e.target.value);
              setSearching(true);
            }}
          />
          {searching && (
            <div className="giving-results">
              <strong>{results.length ? "Sample campaigns" : "No matching campaigns"}</strong>
              {results.map((m) => (
                <Link key={m.id} href={"/campaign/" + m.slug}>
                  <img alt="" width="45" height="35" src={m.photo} />
                  {m.title}
                </Link>
              ))}
              <button type="submit">Search the full ledger</button>
            </div>
          )}
        </form>
        <div className="giving-actions">
          <button
            type="button"
            aria-label="Search"
            className="giving-icon mobile-search"
            onClick={() => {
              setSearching(true);
              requestAnimationFrame(() => field.current?.focus());
            }}
          >
            <IconSearch />
          </button>
          <Link className="giving-start" href="/start">
            Start fundraising
          </Link>
          <Link className="giving-zakat" href="/zakat">
            <IconMoonStar />
            <span className="gz-label">Zakat</span>
          </Link>
          <HeaderBarWallet openMenu={() => menu.current?.showModal()} />
          <button
            type="button"
            className="giving-icon"
            aria-label="Open menu"
            aria-haspopup="dialog"
            onClick={() => menu.current?.showModal()}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden
            >
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>
        </div>
      </nav>
      <dialog
        className="giving-menu"
        ref={menu}
        aria-label="WhiteDon menu"
        onClick={(e) => {
          if (e.target === e.currentTarget || (e.target as Element).closest("a")) menu.current?.close();
        }}
      >
        <div className="giving-menu-body">
          <div className="giving-tools">
            <button
              type="button"
              aria-label="Close menu"
              className="giving-icon"
              onClick={() => menu.current?.close()}
            >
              ×
            </button>
            <button type="button" aria-label="Toggle theme" className="giving-icon" onClick={toggle}>
              {dark ? <IconSun /> : <IconMoon />}
            </button>
          </div>
          <div
            className="giving-wallet"
            onClickCapture={(e) => {
              if ((e.target as Element).closest('[aria-label="Connect wallet"],[data-wallet-switch]'))
                menu.current?.close();
            }}
          >
            {wallet}
          </div>
          <nav aria-label="Explore WhiteDon">
            {main.map((it) => (
              <Link key={it.href} href={it.href}>
                {it.href === "/#campaigns" ? "Discover campaigns" : it.label}
              </Link>
            ))}
            <Link href="/zakat/calculator">Zakat calculator</Link>
            <Link href="/zakat/wallet">Zakat wallet</Link>
            <Link href="/start">Start fundraising</Link>
            <details>
              <summary>For charities and signers</summary>
              {pro
                .filter((it) => it.href !== "/start")
                .map((it) => (
                  <Link key={it.href} href={it.href}>
                    {it.label}
                  </Link>
                ))}
            </details>
            <Link href="/about">About WhiteDon</Link>
          </nav>
        </div>
      </dialog>
    </header>
  );
}
