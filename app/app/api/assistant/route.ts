import { planDonation } from "@/lib/assistant";
import { getState } from "@/lib/server";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body } from "@/lib/validate";

// a cold read from the public fallback RPC takes about 35 s (lib/rpcFailover.ts)
export const maxDuration = 60;

export async function POST(req: Request) {
  const rl = limited(req, "assistant", 20, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.assistant);
  if (b instanceof Response) return b;
  const { text, lang } = b as { text?: string; lang?: string };
  const l = lang === "tr" ? "tr" : "en";
  if (!text || !text.trim())
    return Response.json({ error: l === "tr" ? "Neyi desteklemek istediğini yaz." : "Tell me what you would like to support." }, { status: 400 });
  const state = await getState().catch(() => null);
  return Response.json(await planDonation(text, state, l));
}
