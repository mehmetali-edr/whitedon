import type { Metadata } from "next";
import { Plus_Jakarta_Sans, JetBrains_Mono, Instrument_Serif } from "next/font/google";
import "@astryxdesign/core/astryx.css";
import "./globals.css";
import "./design-v2.css";
import "./design-v3.css";
import "./design-v4.css";
import "./design-perf.css";
import "./design-v5.css";
import "./design-v6.css";
import "./design-demo.css";
import "./giving.css";
import "./zakat.css";
import Providers from "@/components/Providers";
import Shell from "@/components/Shell";
import TranslateGuard from "@/components/TranslateGuard";

const sans = Plus_Jakarta_Sans({ variable: "--font-sans", subsets: ["latin"] });
const mono = JetBrains_Mono({ variable: "--font-mono", subsets: ["latin"] });
const serif = Instrument_Serif({ variable: "--font-serif", subsets: ["latin", "latin-ext"], weight: "400", style: ["normal", "italic"] });

export const metadata: Metadata = {
  metadataBase: new URL("https://whitedon.vercel.app"),
  title: "WhiteDon · Traceable donations on Solana",
  description: "Follow a donation to the invoice it paid, who approved it and who received the goods. Demo on Solana devnet with test money and sample campaigns.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" data-theme="light" suppressHydrationWarning className={`${sans.variable} ${mono.variable} ${serif.variable}`}>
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
