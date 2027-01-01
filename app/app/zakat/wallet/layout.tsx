import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Zakat wallet · WhiteDon",
  description: "Follow your zakat year, pay across campaigns and keep a yearly statement. Demo with test money.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
