"use client";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { RPC } from "@/lib/chain";

export default function Providers({ children }: { children: ReactNode }) {
  // Phantom and other Wallet Standard wallets register themselves.
  const wallets = useMemo(() => [], []);
  return (
    <ConnectionProvider endpoint={RPC}>
      <WalletProvider
        wallets={wallets}
        autoConnect
        // Every send path already shows its own friendly message; the adapter's
        // default handler would also console.error, which Next shows as an overlay.
        onError={(e) => console.warn("[wallet]", e.name, e.message)}
      >
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
