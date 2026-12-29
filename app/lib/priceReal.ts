// Which paid invoices count as real purchases in the public price index (lib/priceIndex).
import type { ChainState } from "./chain";
import { isPublicId } from "./publicTotals";
import { ARCHIVE } from "./catalog";
import { isTestCampaign } from "./ownCampaign";
import cfg from "./chain-config.json";

/**
 * Only a purchase by a real charity counts as a real price: a campaign under the new rules whose
 * independent signer the verification desk verified (not the sandbox registrar), not opened by the
 * server's demo charity key, and not a sample (showcase, archive). Everything else is demo data:
 * sample and archive campaigns, demo-mode and sandbox runs, Squads tests and old runs without rules.
 */
export function isDemoCampaign(id: number, state: Partial<Pick<ChainState, "campaigns" | "registry">> | null, orgKey: string = cfg.org) {
  if (isPublicId(id) || ARCHIVE.some((m) => m.id === id)) return true;
  const c = state?.campaigns?.find((x) => x.id === id);
  if (!c || !c.rules || c.authority === orgKey) return true;
  if (isTestCampaign(c, state?.registry)) return true;
  const ind = state?.registry?.independents.find((i) => i.wallet === c.rules!.independent);
  return !ind || !!ind.sandbox;
}

