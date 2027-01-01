import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Pay your zakat · WhiteDon",
  description: "Pay zakat once or as part of your zakat year, and get a link that follows it. Demo with test money.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
