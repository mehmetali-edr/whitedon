// Pilot requests from the "For charities" page, kept in the app's store (no email service).
import { limited } from "@/lib/ratelimit";
import { store, update } from "@/lib/store";
import { SCHEMAS, body } from "@/lib/validate";

export type Pilot = { at: number; org: string; name: string; contact: string; kind: string; size: string; message: string };
const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);

export async function POST(req: Request) {
  const rl = limited(req, "pilot", 3, 600);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.pilot);
  if (b instanceof Response) return b;
  const p: Pilot = { at: Date.now(), org: clip(b.org, 120), name: clip(b.name, 80), contact: clip(b.contact, 120), kind: clip(b.kind, 40), size: clip(b.size, 40), message: clip(b.message, 1500) };
  if (!p.org || !p.contact) return Response.json({ error: "Please give your organisation's name and a way to reach you." }, { status: 400 });
  if (b.website) return Response.json({ ok: true }); // honeypot field for bots
  await update<Pilot[]>("pilot-requests", [], (l) => [...l.slice(-499), p]);
  return Response.json({ ok: true });
}

// Count only: the requests themselves are private.
export async function GET() {
  const l = (await store.get<Pilot[]>("pilot-requests")) ?? [];
  return Response.json({ requests: l.length });
}
