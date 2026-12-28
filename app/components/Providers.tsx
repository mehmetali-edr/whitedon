"use client";
import { useMemo, type ReactNode } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";
import { RPC, rpcFailover } from "@/lib/chain";
import { SandboxWalletAdapter } from "@/lib/sandbox";

export default function Providers({ children }: { children: ReactNode }) {
  // Phantom and other Wallet Standard wallets register themselves. The sandbox wallet signs
  // with the test keys the role sandbox made in this browser (devnet only).
  const wallets = useMemo(() => [new SandboxWalletAdapter()], []);
  return (
    <ConnectionProvider endpoint={RPC} config={{ commitment: "confirmed", fetch: rpcFailover.fetch }}>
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
