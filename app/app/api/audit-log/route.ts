// Public audit log: transactions server-held keys signed through the server's send path, newest first.
import { auditDigest, readAudit } from "@/lib/serverAudit";
import { castOf } from "@/lib/zakatDemo";
import { demoKeyNames, nameDemoKeys } from "@/lib/auditNames";

export const dynamic = "force-dynamic";

export async function GET() {
  let names: Record<string, string> = {};
  try { names = demoKeyNames(castOf()); } catch {}
  const entries = nameDemoKeys(await readAudit(), names);
  return Response.json({ entries, digest: auditDigest(entries) });
}
