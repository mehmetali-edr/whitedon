"use client";
// The wallet button in the header bar: "Connect" opens the wallet list; once connected it shows the
// short address and opens the menu, where the full wallet panel (copy, balances, switch, disconnect) lives.
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { IconWallet } from "./Icons";

export default function HeaderBarWallet({ openMenu }: { openMenu: () => void }) {
  const { publicKey, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const address = publicKey?.toBase58();
  if (!address)
    return (
      <button type="button" className="giving-wallet-pill" aria-label="Connect wallet" onClick={() => setVisible(true)} disabled={connecting}>
        <IconWallet />
        <span className="gw-label">{connecting ? "Connecting…" : "Connect"}</span>
      </button>
    );
  const short = address.slice(0, 4) + "…" + address.slice(-4);
  return (
    <button type="button" className="giving-wallet-pill connected" aria-label={`Wallet ${short}: open the wallet menu`} title={address} onClick={openMenu}>
      <IconWallet />
      <span className="gw-dot" aria-hidden />
      <span className="gw-label mono">{short}</span>
    </button>
  );
}
