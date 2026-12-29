import ZakatCalculator from "@/components/ZakatCalculator";

export const metadata = { title: "Zakat calculator · WhiteDon" };

export default function CalculatorPage() {
  return (
    <div className="z-calc">
      <header className="z-banner">
        <div>
          <h1>Zakat calculator</h1>
          <p>Enter your assets and debts, then choose a nisab method to estimate your zakat. No wallet required.</p>
          <a href="#z-result">Jump to your estimate ↓</a>
        </div>
        <img src="/giving/zakat.svg" width="560" height="340" alt="" loading="lazy" decoding="async" />
      </header>
      <ZakatCalculator />
    </div>
  );
}
