import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Follow a gift · WhiteDon",
  description: "From the vault to the invoice, the approvals, the payment and the delivery. Each step links to its Solana record.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
