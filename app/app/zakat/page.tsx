"use client";
// Zakat hub: the calculator (no wallet needed) and the way into the zakat wallet.
// Also embedded in /faith under the Islam tab.
import Link from "next/link";
import ZakatCalculator from "@/components/ZakatCalculator";

export default function Zakat() {
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <span className="eyebrow">Zakat</span>
          <h1 style={{ fontSize: 30 }}>Calculate and pay zakat, tracked on chain</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 700 }}>
            Zakat is recorded with its own label, and the WhiteDon program only lets it reach campaigns that serve eligible recipients: people in need after disasters, and students in need. Other campaigns reject it on chain.
          </p>
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <Link className="btn white" href="/zakat/calculator">Calculator</Link>
          <Link className="btn" href="/zakat/wallet">Zakat wallet →</Link>
        </div>
      </div>
      <ZakatCalculator />
    </>
  );
}
