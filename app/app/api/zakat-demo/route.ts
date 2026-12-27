// Demo mode (zakat): runs one step of a visitor's own demo on devnet, with test keys and test dollars.
import { ZSTEPS, castLabels, castOf, readRun, receiptView, runZStep, validRun, type ZStep } from "@/lib/zakatDemo";
import { programError } from "@/lib/errors";
import { limited } from "@/lib/ratelimit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const run = new URL(req.url).searchParams.get("run");
  if (!validRun(run)) return Response.json({ error: "Unknown demo run." }, { status: 400 });
  const r = await readRun(run);
  const cast = castOf();
  return Response.json({ run: r, receipt: r.done.includes("decide") ? await receiptView(run) : null, cast: Object.entries(cast).map(([k, wallet]) => ({ role: castLabels[k as keyof typeof castLabels], wallet })) });
}

export async function POST(req: Request) {
  const rl = limited(req, "zakat-demo", 12, 60);
  if (rl) return rl;
  let b: { run?: unknown; step?: unknown; zakat?: unknown };
  try { b = await req.json(); } catch { return Response.json({ error: "Bad request" }, { status: 400 }); }
  if (!validRun(b.run)) return Response.json({ error: "Unknown demo run." }, { status: 400 });
  if (!ZSTEPS.includes(b.step as ZStep)) return Response.json({ error: "Unknown step" }, { status: 400 });
  const r = await readRun(b.run);
  if (r.done.includes(b.step as ZStep)) return Response.json({ error: "This step already ran. Start a new demo to run it again." }, { status: 400 });
  try {
    return Response.json(await runZStep(b.run, b.step as ZStep, { zakat: b.zakat }));
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
