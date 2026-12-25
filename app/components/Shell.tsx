"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import DonationAssistant from "./DonationAssistant";
import { Aurora, Manifesto } from "./Motion";
import { setLang, useLang } from "@/lib/lang";
import { useSession } from "@/lib/useSession";
import { Glyph } from "./Glyph";
import {
  IconMoonStar, IconHeart, IconHome, IconLedger, IconMoon, IconSearch, IconShield, IconSun, LogoMark,
  IconWallet, IconMedal, IconPen, IconSpark, IconPlay, IconRoute, IconFileCheck, IconBuilding, IconCalc, IconBox, IconDepot, IconCart,
} from "./Icons";

const HeaderWallet = dynamic(() => import("./HeaderWallet"), { ssr: false });

// The sidebar keeps a few main entries. Pages that belong together share one entry and get a
// tab strip at the top (SECTIONS); everything for charities and signers sits in one group that
// stays closed unless you are on one of its pages. Every old URL still works.
type Item = { href: string; label: string; icon: (p: { size?: number }) => ReactNode; match?: string[]; tab?: string };
const MAIN: Item[] = [
  { href: "/", label: "Home", icon: IconHome, tab: "Home" },
  { href: "/#campaigns", label: "Campaigns", icon: IconHeart, match: ["/campaign", "/give"] },
  { href: "/faith", label: "Faith & zakat", icon: IconMoonStar, match: ["/faith", "/zakat"], tab: "Faith" },
  { href: "/goods", label: "Give goods", icon: IconBox, match: ["/goods"] },
  { href: "/impact", label: "My giving", icon: IconWallet, match: ["/impact", "/track", "/badges"], tab: "Mine" },
  { href: "/ledger", label: "Transparency", icon: IconLedger, match: ["/ledger", "/verify", "/prices", "/registry", "/audit-log"], tab: "Ledger" },
];
const PRO: Item[] = [
  { href: "/for-charities", label: "For charities", icon: IconHeart, match: ["/for-charities"] },
  { href: "/org", label: "Charity panel", icon: IconBuilding, match: ["/org"] },
  { href: "/orders", label: "Purchase orders", icon: IconCart, match: ["/orders", "/supplier"] },
  { href: "/review", label: "Invoice review", icon: IconShield, match: ["/review"] },
  { href: "/signers", label: "Signer panel", icon: IconPen, match: ["/signers"] },
  { href: "/depot", label: "Depot", icon: IconDepot, match: ["/depot"] },
  { href: "/witness", label: "Delivery witness", icon: IconShield, match: ["/witness"] },
  { href: "/start", label: "Start a campaign", icon: IconSpark, match: ["/start"] },
  { href: "/sandbox", label: "Role sandbox", icon: IconPen, match: ["/sandbox"] },
  { href: "/demo", label: "Demo mode", icon: IconPlay, match: ["/demo"] },
];
/** Tab strips shown above pages that share a sidebar entry. */
const SECTIONS: { tabs: { href: string; label: string; icon: Item["icon"] }[] }[] = [
  { tabs: [{ href: "/faith", label: "Faith-based giving", icon: IconMoonStar }, { href: "/zakat/calculator", label: "Zakat calculator", icon: IconCalc }, { href: "/zakat/wallet", label: "Zakat wallet", icon: IconWallet }] },
  { tabs: [{ href: "/impact", label: "My donations", icon: IconWallet }, { href: "/track", label: "Track a donation", icon: IconRoute }, { href: "/badges", label: "Badges", icon: IconMedal }] },
  { tabs: [{ href: "/ledger", label: "Open ledger", icon: IconLedger }, { href: "/verify", label: "Verify a file", icon: IconFileCheck }, { href: "/prices", label: "Price index", icon: IconCart }, { href: "/registry", label: "Registry", icon: IconShield }, { href: "/audit-log", label: "Server log", icon: IconLedger }] },
];
const under = (path: string, p: string) => path === p || path.startsWith(p + "/");
const isOn = (path: string, it: Item) => (it.href === "/" ? path === "/" : (it.match ?? [it.href]).some((p) => under(path, p)));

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
  const { anyRole } = useSession();
  const inPro = PRO.some((it) => isOn(path, it));
  const [proOpen, setProOpen] = useState(inPro);
  useEffect(() => {
    if (inPro) setProOpen(true);
  }, [inPro]);
  const section = SECTIONS.find((s) => s.tabs.some((t) => under(path, t.href)) || (s.tabs[0].href === "/faith" && path === "/zakat"));

  return (
    <div className="shell">
      <Aurora />
      <aside className="side">
        <Link href="/" className="brand">
          <span className="brand-mark"><LogoMark size={34} /></span> WhiteDon
        </Link>
        <Link href="/try" className={`try-cta ${path === "/try" ? "on" : ""}`}>
          <IconPlay /> Try it in 60 seconds
        </Link>
        <nav className="nav">
          {MAIN.map((it) => (
            <Link key={it.href} href={it.href} className={isOn(path, it) ? "on" : ""}>
              <it.icon /> {it.label}
            </Link>
          ))}
          <button type="button" className={`nav-fold ${proOpen ? "open" : ""}`} aria-expanded={proOpen} onClick={() => setProOpen(!proOpen)}>
            <span className="row" style={{ gap: 6, display: "inline-flex" }}>{!anyRole && <Glyph name="lock" size={12} />}For charities &amp; signers</span>
            <span className="nav-fold-caret" aria-hidden>▾</span>
          </button>
          {proOpen && (
            <div className="nav-sub">
              {PRO.map((it) => (
                <Link key={it.href} href={it.href} className={isOn(path, it) ? "on" : ""}>
                  <it.icon /> {it.label}
                </Link>
              ))}
            </div>
          )}
        </nav>
        <Manifesto />
        <Link href="/about" className="note side-about">About WhiteDon</Link>
      </aside>
      <div className="main">
        <div className="net-notice" role="note">Demo on Solana devnet: test money, sample campaigns and fictional organizations.</div>
        <header className="top">
          <Link href="/" className="brand-mobile">
            <span className="brand-mark" style={{ width: 30, height: 30 }}><LogoMark size={30} /></span> WhiteDon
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
        {section && (
          <nav className="section-tabs" aria-label="Section">
            {section.tabs.map((t) => (
              <Link key={t.href} href={t.href} className={under(path, t.href) || (t.href === "/faith" && path === "/zakat") ? "on" : ""}>
                <t.icon size={16} /> {t.label}
              </Link>
            ))}
          </nav>
        )}
        <main className="page" key={path}>{children}</main>
        <footer className="foot note">
          <span>WhiteDon · demo on Solana devnet</span>
          <Link className="x" href="/about">About</Link>
          <Link className="x" href="/for-charities">For charities</Link>
          <Link className="x" href="/archive">Archive</Link>
        </footer>
      </div>
      <nav className="tabbar">
        {MAIN.filter((n) => n.tab).map((it) => (
          <Link key={it.href} href={it.href} className={isOn(path, it) ? "on" : ""}>
            <it.icon /> {it.tab}
          </Link>
        ))}
        <Link href="/org" className={inPro ? "on" : ""}>
          <IconBuilding /> Charities
        </Link>
      </nav>
      <DonationAssistant />
    </div>
  );
}
