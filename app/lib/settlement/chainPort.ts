// R03: the settlement engine's chain port on a real RPC (the preview's devnet, or a local validator).
// No Next.js or store imports: lib/settlement/server.ts and scripts/settlement-localnet.mts both use it.
import { AnchorProvider } from "@anchor-lang/core";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PROGRAM_ID, campaignPda, getProgram, vaultPda } from "../chain";
import { buildDonateTx } from "../donateTx";
import { MEMO_PROGRAM, memoIx } from "../memo";
import type { GiftSeen } from "./model";
import type { ChainPort } from "./engine";

function readOnly(conn: Connection) {
  const w = { publicKey: Keypair.generate().publicKey, signTransaction: async <T,>(t: T) => t, signAllTransactions: async <T,>(t: T[]) => t };
  return getProgram(new AnchorProvider(conn, w, {}));
}

export function makeChainPort(conn: Connection, kp: Keypair, cluster: string): ChainPort {
  const program = readOnly(conn);
  return {
    program: PROGRAM_ID.toBase58(),
    cluster,
    partner: kp.publicKey.toBase58(),
    async campaign(id) {
      const pda = campaignPda(id);
      const c = await program.account.campaign.fetch(pda);
      return { pda: pda.toBase58(), mint: c.mint.toBase58() };
    },
    async build(plan) {
      // the real donate instruction, signed by the partner; whole token units only
      const tx: Transaction = await buildDonateTx(conn, kp.publicKey, [{ campaignId: plan.campaign, amount: Number(plan.units) / 1e6 }], plan.kind);
      tx.add(memoIx(kp.publicKey, plan.memo));
      const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
      tx.feePayer = kp.publicKey;
      tx.recentBlockhash = blockhash;
      tx.sign(kp);
      return { sig: bs58.encode(tx.signature!), blockhash, lastValid: lastValidBlockHeight, bytes: tx.serialize().toString("base64") };
    },
    async send(bytes) {
      await conn.sendRawTransaction(Buffer.from(bytes, "base64"), { skipPreflight: true, maxRetries: 0 });
    },
    async seen(a) {
      const st = (await conn.getSignatureStatuses([a.sig], { searchTransactionHistory: true })).value[0];
      const finalizedHeight = await conn.getBlockHeight("finalized").catch(() => null);
      // the partner's own signature history as a second look before anything is rebuilt
      const hist = st ? [] : await conn.getSignaturesForAddress(kp.publicKey, { limit: 50 }, "confirmed").catch(() => null);
      return { status: st ? { err: st.err, confirmation: st.confirmationStatus ?? null } : null, finalizedHeight: hist === null ? null : finalizedHeight, inHistory: !!st || !!hist?.some((h) => h.signature === a.sig) };
    },
    async read(sig): Promise<GiftSeen | null> {
      // a lagging or failed read is not a mismatch: null, and the engine looks again later
      const tx = await conn.getParsedTransaction(sig, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }).catch(() => null);
      if (!tx) return null;
      const ixs = tx.transaction.message.instructions;
      const memos = ixs.filter((i) => i.programId.equals(MEMO_PROGRAM) && "parsed" in i && typeof i.parsed === "string").map((i) => (i as { parsed: string }).parsed);
      const donate = ixs.find((i) => i.programId.equals(PROGRAM_ID) && "accounts" in i) as { accounts: PublicKey[] } | undefined;
      let donation: GiftSeen["donation"] = null, vaultMint: string | null = null;
      if (donate) {
        const d = await program.account.donation.fetchNullable(donate.accounts[5]);
        if (d) donation = { pda: donate.accounts[5].toBase58(), campaign: d.campaign.toBase58(), donor: d.donor.toBase58(), amount: d.amount.toString(), kind: Number(d.kind) };
        const v = await conn.getParsedAccountInfo(vaultPda(donate.accounts[1])).catch(() => null);
        const info = (v?.value?.data as { parsed?: { info?: { mint?: string } } } | undefined)?.parsed?.info;
        vaultMint = info?.mint ?? null;
      }
      return { ok: !tx.meta?.err, cluster, programs: ixs.map((i) => i.programId.toBase58()), signers: tx.transaction.message.accountKeys.filter((k) => k.signer).map((k) => k.pubkey.toBase58()), memos, donation, vaultMint };
    },
    async balance(mint) {
      const ata = getAssociatedTokenAddressSync(new PublicKey(mint), kp.publicKey);
      const [t, l] = await Promise.all([conn.getTokenAccountBalance(ata, "confirmed").then((r) => BigInt(r.value.amount)).catch(() => BigInt(0)), conn.getBalance(kp.publicKey, "confirmed")]);
      return { units: t, lamports: l };
    },
    pause: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

