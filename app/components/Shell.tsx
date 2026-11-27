"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import DonationAssistant from "./DonationAssistant";
import { IconMoonStar, IconHeart, IconHome, IconLedger, IconMoon, IconSearch, IconShield, IconSun, LogoMark } from "./Icons";

const WalletMultiButton = dynamic(
  async () => (await import("@solana/wallet-adapter-react-ui")).WalletMultiButton,
  { ssr: false }
);

const NAV = [
  { href: "/", label: "Home", icon: IconHome },
  { href: "/#campaigns", label: "Campaigns", icon: IconHeart },
  { href: "/ledger", label: "Open ledger", icon: IconLedger },
  { href: "/review", label: "Invoice review", icon: IconShield },
  { href: "/zakat", label: "Zakat", icon: IconMoonStar },
];

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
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
  const on = (href: string) => (href === "/" ? path === "/" : path.startsWith(href.replace("/#campaigns", "/campaign")));

  return (
    <div className="shell">
      <aside className="side">
        <Link href="/" className="brand">
          <span className="brand-mark"><LogoMark /></span> WhiteDon
        </Link>
        <nav className="nav">
          {NAV.map(({ href, label, icon: I }) => (
            <Link key={href} href={href} className={on(href) ? "on" : ""}>
              <I /> {label}
            </Link>
          ))}
        </nav>
        <div className="side-card">
          <b>Every dollar, traced</b>
          Donations sit in an on-chain vault and only reach suppliers through audited, multi-signed invoices.
        </div>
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
            <WalletMultiButton />
          </div>
        </header>
        <main className="page">{children}</main>
      </div>
      <nav className="tabbar">
        {NAV.map(({ href, label, icon: I }) => (
          <Link key={href} href={href} className={on(href) ? "on" : ""}>
            <I /> {label.replace("Invoice review", "Review").replace("Open ledger", "Ledger")}
          </Link>
        ))}
      </nav>
      <DonationAssistant />
    </div>
  );
}
