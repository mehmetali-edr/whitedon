// Has the payment with this Solana Pay reference landed? Polled by the /give page.
import { findByReference, parseKey } from "@/lib/phonePay";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    return Response.json(await findByReference(parseKey(new URL(req.url).searchParams.get("reference"), "reference")));
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
