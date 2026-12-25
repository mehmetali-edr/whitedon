// Opens one showcase campaign that holds Circle's devnet USDC (signed in as the charity wallet).
// Run: npx tsx scripts/usdc-campaign.mts [baseUrl]
import { localKey, signInAs } from "./signin.mts";

const BASE = process.argv[2] ?? "http://localhost:3201";
const { cookie } = await signInAs(BASE, localKey("org"));
const draft = {
  title: "Winter coats for 200 children in Quillmere",
  category: 0,
  urgent: true,
  goalUsd: 9000,
  location: "Quillmere, fictional place",
  org: "Anatolia Relief Network",
  blurb: "It drops to −25 °C in Quillmere. Warm coats, boots and gloves for 200 children of families who lost work this winter. This campaign takes Circle's USDC on Solana devnet.",
  lines: [],
  mode: "rules",
};
const r = await fetch(BASE + "/api/campaign-agent", { method: "POST", headers: { cookie }, body: JSON.stringify({ action: "open", draft }) });
console.log(r.status, JSON.stringify(await r.json()).slice(0, 600));
