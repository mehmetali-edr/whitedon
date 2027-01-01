import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Zakat · WhiteDon",
  description: "Work out your zakat, choose a campaign in the zakat category and follow it to the delivery. Demo with test money.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
