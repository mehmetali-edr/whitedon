import { planDonation } from "@/lib/assistant";
import { getState } from "@/lib/server";

export async function POST(req: Request) {
  const { text } = (await req.json()) as { text?: string };
  if (!text || !text.trim()) return Response.json({ error: "Tell me what you would like to support." }, { status: 400 });
  const state = await getState().catch(() => null);
  return Response.json(await planDonation(text, state));
}
