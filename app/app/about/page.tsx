import type { Metadata } from "next";
import Link from "next/link";
import { NOT_COLLECTOR } from "@/lib/zakatLabel";
import Team from "@/components/Team";

export const metadata: Metadata = { title: "About · WhiteDon", description: "Who is behind WhiteDon, and what is real and what is a sample in this devnet demo." };

export default function About() {
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <h1 style={{ fontSize: 30 }}>Who is behind WhiteDon</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            WhiteDon helps licensed charities show zakat givers what their zakat paid for: each payment is tied to a supplier&apos;s invoice, an independent approval and a delivery confirmation that anyone can check. {NOT_COLLECTOR}
          </p>
        </div>
      </div>
      <Team full />
      <div className="cards" style={{ marginTop: 18, gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
        <div className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
          <h2 style={{ fontSize: 19 }}>What is real today</h2>
          <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>
            <li>The program on Solana devnet and the rules it enforces.</li>
            <li>Every transaction, invoice file and fingerprint you can open here.</li>
            <li>The refusals: try to cheat it in the <Link className="x" href="/sandbox#cheat">role sandbox</Link>.</li>
          </ul>
        </div>
        <div className="card pad grid" style={{ gap: 8, alignContent: "start" }}>
          <h2 style={{ fontSize: 19 }}>What is a sample</h2>
          <ul className="note" style={{ margin: 0, paddingLeft: 18 }}>
            <li>The money: test dollars with no value.</li>
            <li>The campaigns, places, organizations, suppliers, accountant and witness: made up. WhiteDon plays these roles with test keys.</li>
            <li>The delivery photo: a stock picture.</li>
            <li>Pictures are illustrations, not photos of real recipients.</li>
          </ul>
        </div>
      </div>
    </>
  );
}
