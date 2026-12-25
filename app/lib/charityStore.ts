// The stored words (story, place) of campaigns opened by organizations, kept in the shared store so
// every server instance knows them. Separate from charityCampaigns.ts so server.ts can read it.
import "server-only";
import type { CampaignMeta } from "./catalog";
import { store } from "./store";

export const CHARITY_KEY = "charity-campaigns";
let metas: CampaignMeta[] = [];
export const charityMetas = () => metas;
export async function refreshCharityMetas() {
  try {
    metas = Object.values((await store.get<Record<string, CampaignMeta>>(CHARITY_KEY)) ?? {});
  } catch {} // a store hiccup keeps the last list
}
