import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Campaign · WhiteDon",
  description: "The vault, the invoices, who approved each one and who confirmed the delivery, each with its Solana record. Sample campaign, test money.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
