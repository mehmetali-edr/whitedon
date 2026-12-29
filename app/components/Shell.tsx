"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import dynamic from "next/dynamic";
import GivingHeader from "./GivingHeader";
import { DEMO_NOTE } from "./DemoPill";
import DonationAssistant from "./DonationAssistant";
import { Manifesto } from "./Motion";
import { useSession } from "@/lib/useSession";
import RoleMenu, { type RolePage } from "./RoleMenu";
import {
  IconMoonStar, IconHeart, IconHome, IconLedger, IconShield,
  IconWallet, IconMedal, IconPen, IconSpark, IconPlay, IconRoute, IconFileCheck, IconBuilding, IconCalc, IconBox, IconDepot, IconCart,
} from "./Icons";

const HeaderWallet = dynamic(() => import("./HeaderWallet"), { ssr: false });

// The sidebar keeps a few main entries. Pages that belong together share one entry and get a
// tab strip at the top (SECTIONS); everything for charities and signers sits in one group that
// stays closed unless you are on one of its pages. Every old URL still works.
type Item = { href: string; label: string; icon: (p: { size?: number }) => ReactNode; match?: string[]; tab?: string };
const MAIN: Item[] = [
  { href: "/", label: "Home", icon: IconHome, tab: "Home" },
  { href: "/zakat", label: "Zakat", icon: IconMoonStar, match: ["/zakat", "/faith"], tab: "Zakat" },
  { href: "/#campaigns", label: "Zakat campaigns", icon: IconHeart, match: ["/campaign", "/give"] },
  { href: "/impact", label: "Where it went", icon: IconWallet, match: ["/impact", "/track", "/badges"], tab: "Mine" },
  { href: "/sadaqah", label: "Sadaqah", icon: IconHeart, match: ["/sadaqah"] },
  { href: "/goods", label: "Give goods", icon: IconBox, match: ["/goods"] },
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
/** Who each role page is for, shown in the "Role pages" menu. */
const ROLE_PAGES: { href: string; who: string; role: "charity" | "signer" | null }[] = [
  { href: "/org", who: "Charities: open campaigns and upload invoices", role: "charity" },
  { href: "/orders", who: "Charities: order from listed suppliers first", role: "charity" },
  { href: "/review", who: "Charities and signers: check an invoice before payout", role: "signer" },
  { href: "/signers", who: "Vault signers: approve or veto a payout", role: "signer" },
  { href: "/depot", who: "Depots: sign for an incoming parcel", role: null },
  { href: "/witness", who: "Witnesses: confirm that the goods arrived", role: null },
];
const OPEN_PRO = ["/for-charities", "/demo", "/sandbox"];
/** Tab strips shown above pages that share a sidebar entry. */
const SECTIONS: { tabs: { href: string; label: string; icon: Item["icon"] }[] }[] = [
  { tabs: [{ href: "/zakat", label: "Zakat", icon: IconMoonStar }, { href: "/zakat/calculator", label: "Zakat calculator", icon: IconCalc }, { href: "/zakat/wallet", label: "Zakat wallet", icon: IconWallet }, { href: "/zakat/statement", label: "Statement", icon: IconFileCheck }] },
  { tabs: [{ href: "/impact", label: "My donations", icon: IconWallet }, { href: "/track", label: "Track a donation", icon: IconRoute }, { href: "/badges", label: "Badges", icon: IconMedal }] },
  { tabs: [{ href: "/ledger", label: "Open ledger", icon: IconLedger }, { href: "/verify", label: "Verify a file", icon: IconFileCheck }, { href: "/prices", label: "Price index", icon: IconCart }, { href: "/registry", label: "Registry", icon: IconShield }, { href: "/audit-log", label: "Server log", icon: IconLedger }] },
];
const under = (path: string, p: string) => path === p || path.startsWith(p + "/");
const isOn = (path: string, it: Item) => (it.href === "/" ? path === "/" : (it.match ?? [it.href]).some((p) => under(path, p)));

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
  const { anyRole, roles } = useSession();
  const inPro = PRO.some((it) => isOn(path, it)) && path !== "/start";
  // a signed-in role sees its own pages in the row; every role page is also in the "Role pages" menu
  const mine = (href: string) => {
    const r = ROLE_PAGES.find((x) => x.href === href)?.role;
    return r === "charity" ? roles.charity.length > 0 || roles.orgs.length > 0 || roles.desk : r === "signer" ? roles.signer.length > 0 : false;
  };
  const rolePages: RolePage[] = ROLE_PAGES.map((x) => {
    const it = PRO.find((i) => i.href === x.href)!;
    return { href: it.href, label: it.label, icon: it.icon, who: x.who, locked: !anyRole, on: isOn(path, it) };
  });
  const section = SECTIONS.find((s) => s.tabs.some((t) => under(path, t.href)) || (s.tabs[0].href === "/zakat" && path === "/faith"));

  // One layout for every page. Pages for charities and signers get their own tab strip, so they
  // stay one click apart (they are also in the menu, under "For charities and signers").
  return (
    <div className="giving-site">
      <GivingHeader main={MAIN} pro={PRO} wallet={<HeaderWallet />} dark={theme === "dark"} toggle={toggle} />
      {inPro ? (
        <nav className="section-tabs pro-tabs giving-width" aria-label="For charities and signers">
          {PRO.filter((it) => OPEN_PRO.includes(it.href) || mine(it.href)).map((it) => (
            <Link key={it.href} href={it.href} className={isOn(path, it) ? "on" : ""} aria-current={isOn(path, it) ? "page" : undefined}>
              <it.icon size={16} /> {it.label}
            </Link>
          ))}
          <RoleMenu path={path} pages={rolePages} />
        </nav>
      ) : (
        section && (
          <nav className="section-tabs giving-width" aria-label="Section">
            {section.tabs.map((t) => (
              <Link key={t.href} href={t.href} className={(t.href === "/zakat" ? path === "/zakat" : under(path, t.href)) ? "on" : ""}>
                <t.icon size={16} /> {t.label}
              </Link>
            ))}
          </nav>
        )
      )}
      <main key={path} className={path === "/" ? "giving-home" : inPro ? "page giving-width pro-page" : "page giving-width"}>{children}</main>
      <footer className="giving-footer giving-width">
        <Manifesto className="giving-manifesto" />
        <div className="giving-footer-links">
          <span>WhiteDon. {DEMO_NOTE}</span>
          <Link href="/about">About</Link>
          <Link href="/for-charities">For charities</Link>
          <Link href="/archive">Archive</Link>
        </div>
      </footer>
      <DonationAssistant />
    </div>
  );
}
