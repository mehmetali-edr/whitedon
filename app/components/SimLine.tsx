// R03: the settlement partner's simulated gifts, shown as their own line so the vault adds up.
import { usd } from "@/lib/chain";
import { SIM_LINE } from "@/lib/simGifts";
import type { FundTotals } from "@/lib/fundAccounting";

export default function SimLine({ f }: { f: FundTotals }) {
  return (
    <div className="note">
      {SIM_LINE(usd(f.simulated))} in test tokens, signed by the WhiteDon settlement partner (test), not a guest donor.
      They are in the vault, so the vault is {usd(f.raised)} raised + {usd(f.simulated)} card payments (test) − {usd(f.spent)} paid{f.refunded ? ` − ${usd(f.refunded)} refunded` : ""} = {usd(f.vault)}. They are not in the raised figure, the progress bar or the donations.
    </div>
  );
}
