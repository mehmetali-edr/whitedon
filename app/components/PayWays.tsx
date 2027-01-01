// B1: the three ways to pay, said the same way everywhere. Phone QR and Blink gifts are general giving.
import Link from "next/link";

export default function PayWays({ here, slug }: { here: "wallet" | "card"; slug?: string }) {
  const card = slug ? `/pay-card?campaign=${encodeURIComponent(slug)}` : "/pay-card";
  return (
    <div className="note grid" style={{ gap: 4 }} aria-label="Three ways to pay">
      <b>Three ways to pay</b>
      <span>1. <b>Solana wallet</b>: test dollars or devnet USDC straight into the campaign vault. {here === "wallet" ? "(this form)" : slug ? <Link className="x" href={`/campaign/${slug}`}>On the campaign page</Link> : <Link className="x" href="/zakat/pay">Zakat with a wallet</Link>}</span>
      <span>2. <b>Card</b> <span className="chip warn">Test</span>: on the provider&apos;s own page. {here === "card" ? "(this form)" : <Link className="x" href={card}>Give by card</Link>}</span>
      <span>3. <b>Aani</b> (UAE instant bank payment) <span className="chip warn">Simulated</span>: approved in your bank app; simulated here. {here === "card" ? "(this form)" : <Link className="x" href={card}>Give by Aani</Link>}</span>
      <span>Giving from a phone with a Solana Pay QR or a Blink is general giving (sadaqah). For zakat, use <Link className="x" href="/zakat/pay">the zakat page</Link>.</span>
    </div>
  );
}
