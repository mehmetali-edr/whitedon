"use client";
import { useRouter } from "next/navigation";
import { DRAFT } from "@/lib/zakatCheckout";

export default function ZakatPayLink({slug = "", cents, children, className = "btn"}: {
  slug?: string; cents?: number; children: React.ReactNode; className?: string;
}) {
  const router = useRouter();
  return <button type="button" className={className} onClick={() => {
    const amount = cents && Number.isSafeInteger(cents) && cents > 0 ? (cents / 100).toFixed(2) : "";
    sessionStorage.setItem(DRAFT, JSON.stringify({slug, amount, at: Date.now()}));
    router.push("/zakat/pay");
  }}>{children}</button>;
}
