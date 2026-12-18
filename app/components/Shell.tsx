"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import DonationAssistant from "./DonationAssistant";
import { Aurora, Manifesto } from "./Motion";
import { setLang, useLang } from "@/lib/lang";
import {
  IconMoonStar, IconHeart, IconHome, IconLedger, IconMoon, IconSearch, IconShield, IconSun, LogoMark,
  IconWallet, IconMedal, IconPen, IconSpark, IconPlay, IconRoute, IconFileCheck, IconBuilding, IconCalc, IconBox, IconDepot, IconCart,
} from "./Icons";

const HeaderWallet = dynamic(() => import("./HeaderWallet"), { ssr: false });

// `tab` = short label for the mobile tab bar (5 slots).
const NAV = [
  { group: "Give", href: "/", label: "Home", icon: IconHome, tab: "Home" },
  { group: "Give", href: "/#campaigns", label: "Campaigns", icon: IconHeart },
  { group: "Give", href: "/try", label: "Try it in 60 seconds", icon: IconPlay },
  { group: "Give", href: "/faith", label: "Faith-based giving", icon: IconMoonStar, tab: "Faith" },
  { group: "Give", href: "/zakat/wallet", label: "Zakat wallet", icon: IconCalc },
  { group: "Give", href: "/goods", label: "Give goods", icon: IconBox },
  { group: "You", href: "/impact", label: "My donations", icon: IconWallet, tab: "Mine" },
  { group: "You", href: "/track", label: "Track a donation", icon: IconRoute },
  { group: "You", href: "/badges", label: "Badges", icon: IconMedal, tab: "Badges" },
  { group: "Trust", href: "/ledger", label: "Open ledger", icon: IconLedger, tab: "Ledger" },
  { group: "Trust", href: "/review", label: "Invoice review", icon: IconShield },
  { group: "Trust", href: "/verify", label: "Verify a file", icon: IconFileCheck },
  { group: "Trust", href: "/prices", label: "Price index", icon: IconCart },
  { group: "Trust", href: "/signers", label: "Signer panel", icon: IconPen },
  { group: "Organisers", href: "/org", label: "Charity panel", icon: IconBuilding },
  { group: "Organisers", href: "/orders", label: "Purchase orders", icon: IconCart },
  { group: "Organisers", href: "/depot", label: "Depot", icon: IconDepot },
  { group: "Organisers", href: "/start", label: "Start a campaign", icon: IconSpark },
  { group: "Organisers", href: "/demo", label: "Demo mode", icon: IconPlay },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const lang = useLang();
  const [theme, setTheme] = useState<"light" | "dark">("light");
  useEffect(() => {
    const t = (localStorage.getItem("whitedon-theme") as "light" | "dark") || "light";
    setTheme(t);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const toggle = () => {
    const t = theme === "light" ? "dark" : "light";
    localStorage.setItem("whitedon-theme", t);
    setTheme(t);
  };
  const on = (href: string) => (href === "/" ? path === "/" : href === "/faith" ? path.startsWith("/faith") || (path.startsWith("/zakat") && !path.startsWith("/zakat/wallet")) : path.startsWith(href.replace("/#campaigns", "/campaign")));

  return (
    <div className="shell">
      <Aurora />
      <aside className="side">
        <Link href="/" className="brand">
          <span className="brand-mark"><LogoMark /></span> WhiteDon
        </Link>
        <nav className="nav">
          {NAV.map(({ group, href, label, icon: I }, i) => (
            <div key={href}>
              {group !== NAV[i - 1]?.group && <div className="nav-group">{group}</div>}
              <Link href={href} className={on(href) ? "on" : ""}>
                <I /> {label}
              </Link>
            </div>
          ))}
        </nav>
        <Manifesto />
      </aside>
      <div className="main">
        <header className="top">
          <Link href="/" className="brand-mobile">
            <span className="brand-mark" style={{ width: 30, height: 30 }}><LogoMark size={17} /></span> WhiteDon
          </Link>
          <label className="search">
            <IconSearch />
            <input placeholder="Search campaigns, wallets, invoices" onKeyDown={(e) => {
              if (e.key === "Enter") location.href = "/ledger?q=" + encodeURIComponent((e.target as HTMLInputElement).value);
            }} />
          </label>
          <div className="top-actions">
            <span className="chip brand" title="All transactions run on Solana devnet">Devnet</span>
            <button className="icon-btn" onClick={toggle} aria-label="Toggle theme">
              {theme === "light" ? <IconMoon /> : <IconSun />}
            </button>
            <HeaderWallet />
          </div>
        </header>
        <main className="page" key={path}>{children}</main>
      </div>
      <nav className="tabbar">
        {NAV.filter((n) => n.tab).map(({ href, tab, icon: I }) => (
          <Link key={href} href={href} className={on(href) ? "on" : ""}>
            <I /> {tab}
          </Link>
        ))}
      </nav>
      <DonationAssistant />
    </div>
  );
}
