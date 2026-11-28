import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "./design-v2.css";
import "./design-v3.css";
import "./design-v4.css";
import Providers from "@/components/Providers";
import Shell from "@/components/Shell";
import TranslateGuard from "@/components/TranslateGuard";

const sans = Plus_Jakarta_Sans({ variable: "--font-sans", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "WhiteDon · Traceable donations on Solana",
  description: "Donate to verified campaigns and follow every dollar to the invoice it paid. Multi-signer approval, AI Auditor, open ledger.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning className={`${sans.variable} ${mono.variable}`}>
      <head>
        <TranslateGuard />
      </head>
      <body>
        <Providers>
          <Shell>{children}</Shell>
        </Providers>
      </body>
    </html>
  );
}
