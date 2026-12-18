// Role sandbox, server side. The browser made the role keys; only their public addresses come here.
// fund: a little devnet SOL for each role that pays fees or rent, and test dollars (tUSD) for the
//       donor. Limited per visitor and per day, since the org key pays.
// audit: runs the AI Auditor on one invoice of a sandbox campaign (the auditor key signs; it is
//        the one role a visitor cannot hold).
import { LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { MINT, toUnits } from "@/lib/chain";
import { conn, getState, keys, sendTx } from "@/lib/server";
import { auditInvoice } from "@/lib/auditor";
import { limited } from "@/lib/ratelimit";
import { validAddress } from "@/lib/auth";
import { update } from "@/lib/store";

const SANDBOX_MIN_ID = 1_000_000_000;
const DAILY_CAP = 30;
const SOL = { charity: 0.02, signer0: 0.005, signer1: 0.005, signer2: 0.005, donor: 0.005 } as const;

export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { action?: string; addresses?: Record<string, string>; invoice?: string };
  try {
    if (b.action === "fund") {
      const rl = limited(req, "sandbox-fund", 3, 3600);
      if (rl) return rl;
      const a = b.addresses ?? {};
      const roles = Object.keys(SOL) as (keyof typeof SOL)[];
      if (!roles.every((r) => validAddress(a[r]))) throw new Error("Invalid sandbox addresses.");
      if (new Set(roles.map((r) => a[r])).size !== roles.length) throw new Error("Each role needs its own key.");
      const day = new Date().toISOString().slice(0, 10);
      let used = 0;
      await update<Record<string, number>>("sandbox-day", {}, (m) => {
        used = m[day] = (m[day] ?? 0) + 1;
        for (const k of Object.keys(m)) if (k !== day) delete m[k];
      });
      if (used > DAILY_CAP) throw new Error("Today's sandbox budget is used up. Try demo mode, or come back tomorrow.");
      const org = keys.org;
      const donor = new PublicKey(a.donor);
      const ata = getAssociatedTokenAddressSync(MINT, donor);
      const tx = new Transaction();
      for (const r of roles) tx.add(SystemProgram.transfer({ fromPubkey: org.publicKey, toPubkey: new PublicKey(a[r]), lamports: Math.round(SOL[r] * LAMPORTS_PER_SOL) }));
      tx.add(createAssociatedTokenAccountIdempotentInstruction(org.publicKey, ata, donor, MINT), createMintToInstruction(MINT, ata, org.publicKey, toUnits(300).toNumber()));
      return Response.json({ sig: await sendTx(tx, [org]) });
    }
    if (b.action === "audit") {
      const rl = limited(req, "sandbox-audit", 10, 600);
      if (rl) return rl;
      const state = await getState(0);
      const inv = state.invoices.find((i) => i.pda === b.invoice);
      if (!inv || inv.campaign < SANDBOX_MIN_ID) throw new Error("Sandbox invoice not found.");
      if (inv.audited) return Response.json({ note: inv.note ?? null });
      return Response.json({ note: await auditInvoice(inv, state) });
    }
    if (b.action === "balance") return Response.json({ sol: (await conn.getBalance(keys.org.publicKey)) / LAMPORTS_PER_SOL });
    return Response.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 400 });
  }
}
