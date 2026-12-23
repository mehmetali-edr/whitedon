// Public audit log: every transaction a server-held key signed, newest first.
import { auditDigest, readAudit } from "@/lib/serverAudit";

export const dynamic = "force-dynamic";

export async function GET() {
  const entries = await readAudit();
  return Response.json({ entries, digest: auditDigest(entries) });
}
