import ZakatCalculator from "@/components/ZakatCalculator";

export const metadata = { title: "Zakat calculator · WhiteDon" };

export default function CalculatorPage() {
  return (
    <>
      <div className="section-title page-hero">
        <div>
          <span className="eyebrow">Zakat calculator</span>
          <h1 style={{ fontSize: 30 }}>How much zakat do I owe?</h1>
          <p className="muted" style={{ margin: "8px 0 0", maxWidth: 680 }}>List what you own, pick the gold or silver nisab, and see the 2.5% due. Live gold and silver prices. No wallet and no sign-up needed.</p>
        </div>
      </div>
      <ZakatCalculator />
    </>
  );
}
