import anchorPkg from "@anchor-lang/core";
import { createHash } from "crypto";
const anchor: any = anchorPkg;
const BN = anchor.BN;
import {
  createMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  getAccount,
  TOKEN_PROGRAM_ID,
} from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";

describe("whitedon", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.whitedon as any;
  const conn = provider.connection;
  const payer = (provider.wallet as any).payer;

  const signers = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const auditor = Keypair.generate();
  const donor = Keypair.generate();
  const supplier = Keypair.generate();
  const id = new BN(1);
  const [campaign] = PublicKey.findProgramAddressSync(
    [Buffer.from("campaign"), id.toArrayLike(Buffer, "le", 8)],
    program.programId
  );
  const [vault] = PublicKey.findProgramAddressSync(
    [Buffer.from("vault"), campaign.toBuffer()],
    program.programId
  );
  let mint: PublicKey;
  let donorAta: PublicKey;
  let supplierAta: PublicKey;

  const invoicePda = (hash: Buffer) =>
    PublicKey.findProgramAddressSync(
      [Buffer.from("invoice"), campaign.toBuffer(), hash],
      program.programId
    )[0];
  const hashOf = (s: string) =>
    createHash("sha256").update(s).digest() as Buffer;

  async function expectErr(p: Promise<any>, name: string) {
    try {
      await p;
      expect.fail("should have failed");
    } catch (e: any) {
      expect(String(e)).to.include(name);
    }
  }

  before(async () => {
    for (const k of [donor, auditor, ...signers]) {
      const sig = await conn.requestAirdrop(k.publicKey, 2e9);
      await conn.confirmTransaction(sig);
    }
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    donorAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, donor.publicKey)).address;
    supplierAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, supplier.publicKey)).address;
    await mintTo(conn, payer, mint, donorAta, payer, 10_000e6);
  });

  it("creates a campaign", async () => {
    await program.methods
      .createCampaign(id, 0, true, new BN(5000e6), "Quake relief", signers.map((s) => s.publicKey), 2, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    const c: any = await program.account.campaign.fetch(campaign);
    expect(c.title).to.eq("Quake relief");
    expect(c.urgent).to.eq(true);
  });

  it("takes a donation and writes a receipt", async () => {
    await program.methods
      .donate(new BN(1000e6), 0)
      .accounts({ donor: donor.publicKey, campaign, mint, vault, donorToken: donorAta, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([donor])
      .rpc();
    const c: any = await program.account.campaign.fetch(campaign);
    expect(c.raised.toNumber()).to.eq(1000e6);
    // other test files share the validator: only this campaign's receipts
    const ds: any[] = (await program.account.donation.all()).filter((d: any) => d.account.campaign.equals(campaign));
    expect(ds.length).to.eq(1);
    expect(ds[0].account.donor.toBase58()).to.eq(donor.publicKey.toBase58());
  });

  const h1 = hashOf("invoice-food");
  it("pays an audited invoice after threshold approvals", async () => {
    await program.methods
      .submitInvoice([...h1], new BN(300e6), supplier.publicKey, "40 food parcels", "")
      .accounts({ authority: payer.publicKey, campaign })
      .rpc();
    const inv = invoicePda(h1);
    await program.methods.approve().accounts({ signer: signers[0].publicKey, campaign, invoice: inv }).signers([signers[0]]).rpc();
    await program.methods.approve().accounts({ signer: signers[1].publicKey, campaign, invoice: inv }).signers([signers[1]]).rpc();
    // not audited yet
    await expectErr(
      program.methods.execute().accounts({ payer: payer.publicKey, campaign, invoice: inv, mint, vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).rpc(),
      "NotAudited"
    );
    await program.methods.audit(12, false).accounts({ auditor: auditor.publicKey, campaign, invoice: inv }).signers([auditor]).rpc();
    await program.methods.execute().accounts({ payer: payer.publicKey, campaign, invoice: inv, mint, vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).rpc();
    expect(Number((await getAccount(conn, supplierAta)).amount)).to.eq(300e6);
    const c: any = await program.account.campaign.fetch(campaign);
    expect(c.spent.toNumber()).to.eq(300e6);
  });

  it("rejects a duplicate invoice", async () => {
    await expectErr(
      program.methods.submitInvoice([...h1], new BN(1e6), supplier.publicKey, "dup", "").accounts({ authority: payer.publicKey, campaign }).rpc(),
      "already in use"
    );
  });

  const h2 = hashOf("invoice-blankets");
  it("held invoice needs every signer", async () => {
    await program.methods
      .submitInvoice([...h2], new BN(200e6), supplier.publicKey, "60 blankets", "")
      .accounts({ authority: payer.publicKey, campaign })
      .rpc();
    const inv = invoicePda(h2);
    // only the auditor key may audit
    await expectErr(
      program.methods.audit(80, true).accounts({ auditor: signers[0].publicKey, campaign, invoice: inv }).signers([signers[0]]).rpc(),
      "NotAuditor"
    );
    await program.methods.audit(78, true).accounts({ auditor: auditor.publicKey, campaign, invoice: inv }).signers([auditor]).rpc();
    for (const s of signers.slice(0, 2))
      await program.methods.approve().accounts({ signer: s.publicKey, campaign, invoice: inv }).signers([s]).rpc();
    await expectErr(
      program.methods.execute().accounts({ payer: payer.publicKey, campaign, invoice: inv, mint, vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID }).rpc(),
      "NotEnoughApprovals"
    );
    // a third signer vetoes instead
    await program.methods.veto().accounts({ signer: signers[2].publicKey, campaign, invoice: inv }).signers([signers[2]]).rpc();
    const i: any = await program.account.invoice.fetch(inv);
    expect(Object.keys(i.status)[0]).to.eq("vetoed");
  });

  it("outsiders cannot approve", async () => {
    const h3 = hashOf("x");
    await program.methods.submitInvoice([...h3], new BN(1e6), supplier.publicKey, "x", "").accounts({ authority: payer.publicKey, campaign }).rpc();
    await expectErr(
      program.methods.approve().accounts({ signer: donor.publicKey, campaign, invoice: invoicePda(h3) }).signers([donor]).rpc(),
      "NotASigner"
    );
  });

  it("zakat only goes to eligible categories", async () => {
    // campaign 1 is disaster relief: zakat accepted and tracked
    await program.methods
      .donate(new BN(50e6), 1)
      .accounts({ donor: donor.publicKey, campaign, mint, vault, donorToken: donorAta, tokenProgram: TOKEN_PROGRAM_ID })
      .signers([donor])
      .rpc();
    const c: any = await program.account.campaign.fetch(campaign);
    expect(c.zakatRaised.toNumber()).to.eq(50e6);
    const ds: any[] = await program.account.donation.all();
    expect(ds.some((d) => d.account.kind === 1)).to.eq(true);

    // a library campaign (category 1) refuses zakat
    const id2 = new BN(2);
    const [lib] = PublicKey.findProgramAddressSync([Buffer.from("campaign"), id2.toArrayLike(Buffer, "le", 8)], program.programId);
    const [libVault] = PublicKey.findProgramAddressSync([Buffer.from("vault"), lib.toBuffer()], program.programId);
    await program.methods
      .createCampaign(id2, 1, false, new BN(1000e6), "Library", signers.map((s) => s.publicKey), 2, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    await expectErr(
      program.methods
        .donate(new BN(10e6), 1)
        .accounts({ donor: donor.publicKey, campaign: lib, mint, vault: libVault, donorToken: donorAta, tokenProgram: TOKEN_PROGRAM_ID })
        .signers([donor])
        .rpc(),
      "ZakatNotEligible"
    );
  });

  it("claims a soulbound badge only with your own receipt", async () => {
    const [donation0] = PublicKey.findProgramAddressSync(
      [Buffer.from("donation"), campaign.toBuffer(), new BN(0).toArrayLike(Buffer, "le", 8)],
      program.programId
    );
    const badgePda = (owner: PublicKey) =>
      PublicKey.findProgramAddressSync([Buffer.from("badge"), owner.toBuffer(), Buffer.from([0])], program.programId)[0];
    // someone else cannot use the donor's receipt
    const thief = signers[0];
    await expectErr(
      program.methods.claimBadge(0).accounts({ donor: thief.publicKey, campaign, donation: donation0, badge: badgePda(thief.publicKey) }).signers([thief]).rpc(),
      "NotYourDonation"
    );
    await program.methods.claimBadge(0).accounts({ donor: donor.publicKey, campaign, donation: donation0, badge: badgePda(donor.publicKey) }).signers([donor]).rpc();
    const b: any = await program.account.badge.fetch(badgePda(donor.publicKey));
    expect(b.owner.toBase58()).to.eq(donor.publicKey.toBase58());
    expect(b.category).to.eq(0);
  });
  it("accepts other faith-based gift kinds, rejects unknown kinds", async () => {
    const lib = PublicKey.findProgramAddressSync([Buffer.from("campaign"), new BN(2).toArrayLike(Buffer, "le", 8)], program.programId)[0];
    const libVault = PublicKey.findProgramAddressSync([Buffer.from("vault"), lib.toBuffer()], program.programId)[0];
    const accts = { donor: donor.publicKey, campaign: lib, mint, vault: libVault, donorToken: donorAta, tokenProgram: TOKEN_PROGRAM_ID };
    await program.methods.donate(new BN(5e6), 2).accounts(accts).signers([donor]).rpc(); // tithe
    const ds: any[] = await program.account.donation.all();
    expect(ds.some((d) => d.account.kind === 2)).to.eq(true);
    await expectErr(program.methods.donate(new BN(1e6), 9).accounts(accts).signers([donor]).rpc(), "BadKind");
  });
});
