import { STEPS, demoState, resetDemo, runStep, type Step } from "@/lib/demo";
import { programError } from "@/lib/errors";
import { limited } from "@/lib/ratelimit";
import { SCHEMAS, body } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(demoState());
}

export async function POST(req: Request) {
  const rl = limited(req, "demo", 12, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.demo);
  if (b instanceof Response) return b;
  const { step } = b as { step: Step | "reset" };
  if (step === "reset") {
    resetDemo();
    return Response.json({ ok: true });
  }
  if (!STEPS.includes(step)) return Response.json({ error: "Unknown step" }, { status: 400 });
  try {
    return Response.json(await runStep(step));
  } catch (e) {
    return Response.json({ error: programError(e) }, { status: 400 });
  }
}
