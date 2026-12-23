// Organization verification API.
// apply-memo: the memo text to sign; apply: the applicant's wallet signed it (we check on Solana);
// apply-demo: the demo charity key signs for a known org; approve: the desk signs the approval.
import { apply, applyDemo, applyMemo, approve, approveMemo, knownOrgs, listOrgs } from "@/lib/orgs";
import { limited } from "@/lib/ratelimit";
import { requireRole } from "@/lib/auth";
import { SCHEMAS, body } from "@/lib/validate";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ orgs: await listOrgs(), known: knownOrgs() });
}

export async function POST(req: Request) {
  const rl = limited(req, "orgs", 20, 60);
  if (rl) return rl;
  const b = await body(req, SCHEMAS.orgs);
  if (b instanceof Response) return b;
  try {
    switch (b.action) {
      case "apply-memo": return Response.json({ memo: applyMemo(b).memo });
      case "apply": return Response.json({ org: await apply(b) });
      case "apply-demo": return Response.json({ org: await applyDemo(b) });
      case "approve-memo": return Response.json({ memo: (await approveMemo(String(b.name))).memo });
      case "approve": {
        const deny = await requireRole(req, { kind: "desk" });
        if (deny) return deny;
        return Response.json({ org: await approve(String(b.name), b.sig) });
      }
      default: return Response.json({ error: "Unknown action" }, { status: 400 });
    }
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
