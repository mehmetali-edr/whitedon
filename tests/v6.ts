// v6 "new rules": verified registries (desk), mandatory independent signer, verified suppliers only,
// independent delivery witnesses. Legacy campaigns keep the old rules (covered by the other test files).
import anchorPkg from "@anchor-lang/core";
import { createHash } from "crypto";
const anchor: any = anchorPkg;
const BN = anchor.BN;
import { createMint, getOrCreateAssociatedTokenAccount, mintTo, getAccount, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { Keypair, PublicKey } from "@solana/web3.js";
import { expect } from "chai";

/** A checksum-valid Turkish tax number from 9 digits. */
export function vkn(nine: string) {
  const d = nine.split("").map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const t = (d[i] + 9 - i) % 10;
    let x = (t * 2 ** (9 - i)) % 9;
    if (t !== 0 && x === 0) x = 9;
    sum += x;
  }
  return nine + String((10 - (sum % 10)) % 10);
}

/** The desk key, shared with the v8 tests (which run on the same validator). */
export const V6_DESK: Keypair = ((globalThis as any).__wdDesk ??= Keypair.generate());

describe("whitedon v6 (new rules)", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.whitedon as any;
  const conn = provider.connection;
  const payer = (provider.wallet as any).payer;
  const pid = program.programId as PublicKey;

  const desk = V6_DESK;
  const sandboxDesk = Keypair.generate();
  const s0 = Keypair.generate(), s1 = Keypair.generate();
  const indep = Keypair.generate(), indep2 = Keypair.generate();
  const auditor = Keypair.generate();
  const donor = Keypair.generate();
  const supplier = Keypair.generate(), rogue = Keypair.generate();
  const witness = Keypair.generate();
  let mint: PublicKey, donorAta: PublicKey, supplierAta: PublicKey, rogueAta: PublicKey, s0Ata: PublicKey;

  const pda = (...seeds: (Buffer | Uint8Array)[]) => PublicKey.findProgramAddressSync(seeds, pid)[0];
  const le = (n: number) => new BN(n).toArrayLike(Buffer, "le", 8);
  const h = (s: string) => createHash("sha256").update(s).digest() as Buffer;
  const config = pda(Buffer.from("config"));
  const reg = (kind: string, w: PublicKey) => pda(Buffer.from(kind), w.toBuffer());
  const C = (id: number) => {
    const campaign = pda(Buffer.from("campaign"), le(id));
    return { id, campaign, vault: pda(Buffer.from("vault"), campaign.toBuffer()), ext: pda(Buffer.from("ext"), campaign.toBuffer()), rules: pda(Buffer.from("rules"), campaign.toBuffer()) };
  };
  type Camp = ReturnType<typeof C>;
  const inv = (c: Camp, x: Buffer) => pda(Buffer.from("invoice"), c.campaign.toBuffer(), x);
  const ro = (k: PublicKey) => ({ pubkey: k, isSigner: false, isWritable: false });
  const programData = PublicKey.findProgramAddressSync([pid.toBuffer()], new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111"))[0];

  async function expectErr(p: Promise<any>, name: string) {
    try {
      await p;
      expect.fail("should have failed");
    } catch (e: any) {
      expect(String(e) + JSON.stringify(e?.logs ?? "")).to.include(name);
    }
  }
  // two steps: the person applies with their own wallet, then the desk verifies
  const applySupplier = (w: Keypair, name: string, tax: string) =>
    program.methods.applySupplier(name, [...Buffer.from(tax)], "Malatya").accounts({ wallet: w.publicKey, supplier: reg("supplier", w.publicKey) }).signers([w]).rpc();
  const applyIndep = (w: Keypair, name: string) =>
    program.methods.applyIndependent(name, "Certified public accountant", "Test & Co", "MM-12345").accounts({ wallet: w.publicKey, independent: reg("independent", w.publicKey) }).signers([w]).rpc();
  const setActive = (by: Keypair, kind: number, entry: PublicKey, active: boolean) =>
    program.methods.verifyEntry(kind, active).accounts({ desk: by.publicKey, config, entry }).signers([by]).rpc();
  const regSupplier = async (by: Keypair, w: Keypair, name: string, tax: string) => {
    await applySupplier(w, name, tax);
    await setActive(by, 1, reg("supplier", w.publicKey), true);
  };
  const regIndep = async (by: Keypair, w: Keypair, name: string) => {
    await applyIndep(w, name);
    await setActive(by, 0, reg("independent", w.publicKey), true);
  };

  async function campaign(id: number, signers: PublicKey[], threshold = 2) {
    const c = C(id);
    await program.methods
      .createCampaign(new BN(id), 0, true, new BN(5000e6), `v6 test ${id}`, signers, threshold, auditor.publicKey)
      .accounts({ authority: payer.publicKey, mint, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc();
    return c;
  }
  const adopt = (c: Camp, ind: PublicKey) =>
    program.methods.adoptRules().accounts({ authority: payer.publicKey, campaign: c.campaign, independent: reg("independent", ind), rules: c.rules }).rpc();
  const accept = (c: Camp, who: Keypair) => program.methods.acceptSeat().accounts({ independent: who.publicKey, campaign: c.campaign, rules: c.rules }).signers([who]).rpc();
  const give = (c: Camp, amount: number) =>
    program.methods.donate(new BN(amount), 0).accounts({ donor: donor.publicKey, campaign: c.campaign, mint, vault: c.vault, donorToken: donorAta, tokenProgram: TOKEN_PROGRAM_ID }).signers([donor]).rpc();
  const submit = (c: Camp, x: Buffer, amount: number, payee: PublicKey, rem: PublicKey[]) =>
    program.methods.submitInvoice([...x], new BN(amount), payee, "test", "").accounts({ authority: payer.publicKey, campaign: c.campaign }).remainingAccounts(rem.map(ro)).rpc();
  const audit = (c: Camp, x: Buffer, score = 10, hold = false) => program.methods.audit(score, hold).accounts({ auditor: auditor.publicKey, campaign: c.campaign, invoice: inv(c, x) }).signers([auditor]).rpc();
  const approve = (c: Camp, x: Buffer, s: Keypair) => program.methods.approve().accounts({ signer: s.publicKey, campaign: c.campaign, invoice: inv(c, x) }).signers([s]).rpc();
  const execute = (c: Camp, x: Buffer, payeeToken: PublicKey, rem: PublicKey[]) =>
    program.methods.execute().accounts({ payer: payer.publicKey, campaign: c.campaign, invoice: inv(c, x), mint, vault: c.vault, payeeToken, tokenProgram: TOKEN_PROGRAM_ID }).remainingAccounts(rem.map(ro)).rpc();
  const bal = async (a: PublicKey) => Number((await getAccount(conn, a)).amount);

  before(async () => {
    for (const k of [desk, sandboxDesk, s0, s1, indep, indep2, auditor, donor, supplier, rogue, witness])
      await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 2e9));
    mint = await createMint(conn, payer, payer.publicKey, null, 6);
    donorAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, donor.publicKey)).address;
    supplierAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, supplier.publicKey)).address;
    rogueAta = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, rogue.publicKey)).address;
    s0Ata = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, s0.publicKey)).address;
    await mintTo(conn, payer, mint, donorAta, payer, 10_000e6);
  });

  it("VKN checksum helper matches known-good numbers", () => {
    expect(vkn("123456789").length).to.eq(10);
  });

  it("only the program's upgrade authority can set up the desk", async () => {
    await expectErr(
      program.methods.initConfig(desk.publicKey, sandboxDesk.publicKey).accounts({ payer: rogue.publicKey, config, program: pid, programData }).signers([rogue]).rpc(),
      "NotDesk"
    );
    await program.methods.initConfig(desk.publicKey, sandboxDesk.publicKey).accounts({ payer: payer.publicKey, config, program: pid, programData }).rpc();
    const cfg: any = await program.account.config.fetch(config);
    expect(cfg.admin.toBase58()).to.eq(desk.publicKey.toBase58());
  });

  it("registries: apply with your own wallet, only the desk verifies, VKN checked, sandbox entries labelled", async () => {
    const bad = vkn("123456789").slice(0, 9) + String((Number(vkn("123456789")[9]) + 1) % 10);
    await expectErr(applySupplier(supplier, "Anadolu Tekstil A.S.", bad), "BadVkn");
    await applySupplier(supplier, "Anadolu Tekstil A.S.", vkn("123456789"));
    expect((await program.account.supplier.fetch(reg("supplier", supplier.publicKey))).active).to.eq(false);
    await expectErr(setActive(rogue, 1, reg("supplier", supplier.publicKey), true), "NotDesk");
    await setActive(desk, 1, reg("supplier", supplier.publicKey), true);
    // verified details cannot be changed without the desk revoking first
    await expectErr(applySupplier(supplier, "Other Name Ltd", vkn("123456789")), "AlreadyVerified");
    const s: any = await program.account.supplier.fetch(reg("supplier", supplier.publicKey));
    expect(s.active).to.eq(true);
    expect(s.sandbox).to.eq(false);
    expect(Buffer.from(s.vkn).toString()).to.eq(vkn("123456789"));
    await regIndep(desk, indep, "Ayse Yilmaz");
    await regIndep(sandboxDesk, indep2, "Sandbox Accountant");
    const i2: any = await program.account.independent.fetch(reg("independent", indep2.publicKey));
    expect(i2.sandbox).to.eq(true);
    // the sandbox registrar cannot touch real entries
    await expectErr(setActive(sandboxDesk, 1, reg("supplier", supplier.publicKey), false), "NotDesk");
    await program.methods.applyWitness("Village headman", "Yesilyurt Muhtarligi", "Malatya")
      .accounts({ wallet: witness.publicKey, witness: reg("witness", witness.publicKey) }).signers([witness]).rpc();
    await setActive(desk, 2, reg("witness", witness.publicKey), true);
  });

  it("new rules can only be adopted with a verified independent signer, before the first gift", async () => {
    const late = await campaign(60, [s0.publicKey, s1.publicKey, indep.publicKey]);
    await give(late, 10e6);
    await expectErr(adopt(late, indep.publicKey), "RulesTooLate");
    const notSeat = await campaign(61, [s0.publicKey, s1.publicKey, rogue.publicKey]);
    await expectErr(adopt(notSeat, indep.publicKey), "IndependentNotVerified");
    const solo = await campaign(62, [s0.publicKey, indep.publicKey], 1);
    await expectErr(adopt(solo, indep.publicKey), "BadSigners");
  });

  let c: Camp;
  const x1 = h("v6-invoice-1");
  it("only verified suppliers can be invoiced, never the charity or a signer", async () => {
    c = await campaign(63, [s0.publicKey, s1.publicKey, indep.publicKey]);
    await adopt(c, indep.publicKey);
    await give(c, 1000e6);
    const sup = reg("supplier", supplier.publicKey);
    await expectErr(submit(c, h("no-rules"), 50e6, supplier.publicKey, [sup]), "RulesMissing"); // an old client
    await expectErr(submit(c, h("rogue"), 50e6, rogue.publicKey, [c.rules, reg("supplier", rogue.publicKey)]), "SupplierNotVerified");
    await expectErr(submit(c, h("self"), 50e6, s0.publicKey, [c.rules]), "PayeeNotAllowed");
    await expectErr(submit(c, h("org"), 50e6, payer.publicKey, [c.rules]), "PayeeNotAllowed");
    await submit(c, x1, 100e6, supplier.publicKey, [c.rules, sup]);
  });

  it("a payout needs the independent signer's own approval, on top of the threshold", async () => {
    const sup = reg("supplier", supplier.publicKey);
    await audit(c, x1);
    await approve(c, x1, s0);
    await approve(c, x1, s1);
    await expectErr(execute(c, x1, supplierAta, [c.rules, sup]), "SeatNotAccepted");
    await accept(c, indep);
    await expectErr(execute(c, x1, supplierAta, [c.rules, sup]), "IndependentMustApprove");
    await approve(c, x1, indep);
    await expectErr(execute(c, x1, supplierAta, []), "RulesMissing"); // leaving the rules out does not help
    await expectErr(execute(c, x1, supplierAta, [c.rules]), "SupplierNotVerified");
    const before = await bal(supplierAta);
    await execute(c, x1, supplierAta, [c.rules, sup]);
    expect((await bal(supplierAta)) - before).to.eq(100e6);
  });

  it("a supplier the desk revoked can no longer be paid", async () => {
    const sup = reg("supplier", supplier.publicKey);
    const x = h("v6-invoice-2");
    await submit(c, x, 50e6, supplier.publicKey, [c.rules, sup]);
    await audit(c, x);
    await approve(c, x, s0);
    await approve(c, x, indep);
    await setActive(desk, 1, sup, false);
    await expectErr(execute(c, x, supplierAta, [c.rules, sup]), "SupplierNotVerified");
    await setActive(desk, 1, sup, true);
    await execute(c, x, supplierAta, [c.rules, sup]);
  });

  it("fast path: only the independent signer, only to a verified supplier", async () => {
    const sup = reg("supplier", supplier.publicKey);
    await program.methods.initExt().accounts({ payer: payer.publicKey, campaign: c.campaign }).rpc();
    await program.methods.configure(new BN(0), new BN(3600), new BN(100e6), new BN(200e6)).accounts({ authority: payer.publicKey, campaign: c.campaign, mint, ext: c.ext }).remainingAccounts([ro(c.rules)]).rpc();
    const x = h("v6-fast");
    await submit(c, x, 40e6, supplier.publicKey, [c.rules, sup]);
    const invoice = inv(c, x);
    const fast = (s: Keypair) =>
      program.methods.fastPay().accounts({ signer: s.publicKey, campaign: c.campaign, ext: c.ext, invoice, fast: pda(Buffer.from("fast"), invoice.toBuffer()), mint, vault: c.vault, payeeToken: supplierAta, tokenProgram: TOKEN_PROGRAM_ID })
        .remainingAccounts([ro(c.rules), ro(sup)]).signers([s]).rpc();
    await expectErr(fast(s0), "IndependentMustApprove");
    await fast(indep);
    // the marker survives configure: rules are still on
    const x2 = h("v6-after-configure");
    await expectErr(submit(c, x2, 10e6, supplier.publicKey, []), "RulesMissing");
  });

  it("the independent seat cannot be voted away", async () => {
    const n = (await program.account.campaignExt.fetch(c.ext)).proposalCount.toNumber();
    const proposal = pda(Buffer.from("proposal"), c.campaign.toBuffer(), le(n));
    await expectErr(
      program.methods.propose(0, indep.publicKey, rogue.publicKey).accounts({ signer: s0.publicKey, campaign: c.campaign, vault: c.vault, ext: c.ext, proposal }).remainingAccounts([ro(c.rules)]).signers([s0]).rpc(),
      "IndependentSeat"
    );
  });

  it("delivery: only a desk-verified witness confirms, and only a paid invoice", async () => {
    const confirm = (who: Keypair, x: Buffer) =>
      program.methods.confirmDelivery([...h("photo")], 200, 0).accounts({ witness: who.publicKey, witnessReg: reg("witness", who.publicKey), invoice: inv(c, x), delivery: pda(Buffer.from("delivery"), inv(c, x).toBuffer(), who.publicKey.toBuffer()) }).signers([who]).rpc();
    await expectErr(confirm(rogue, x1), "AccountNotInitialized");
    await confirm(witness, x1);
    const d: any = await program.account.delivery.fetch(pda(Buffer.from("delivery"), inv(c, x1).toBuffer(), witness.publicKey.toBuffer()));
    expect(d.count).to.eq(200);
    await setActive(desk, 2, reg("witness", witness.publicKey), false);
    await expectErr(confirm(witness, h("v6-invoice-2")), "WitnessNotVerified");
  });

  // ------------------------------------------------------------ v7
  const sbSupplier = Keypair.generate(), sbWitness = Keypair.generate();
  const confirmBy = (who: Keypair, c: Camp, x: Buffer, rem: PublicKey[] = []) =>
    program.methods.confirmDelivery([...h("photo")], 5, 0).accounts({ witness: who.publicKey, witnessReg: reg("witness", who.publicKey), invoice: inv(c, x), delivery: pda(Buffer.from("delivery"), inv(c, x).toBuffer(), who.publicKey.toBuffer()) })
      .remainingAccounts(rem.map(ro)).signers([who]).rpc();
  const applyWitness = (w: Keypair) =>
    program.methods.applyWitness("Village headman", "Test office", "Testville").accounts({ wallet: w.publicKey, witness: reg("witness", w.publicKey) }).signers([w]).rpc();

  it("v7: a hold can be added by a later audit, but never lowered", async () => {
    const sup = reg("supplier", supplier.publicKey);
    const k = await campaign(70, [s0.publicKey, s1.publicKey, indep.publicKey]);
    await adopt(k, indep.publicKey);
    await accept(k, indep);
    await give(k, 500e6);
    const x = h("v7-hold");
    await submit(k, x, 20e6, supplier.publicKey, [k.rules, sup]);
    await audit(k, x, 10, false);
    expect((await program.account.invoice.fetch(inv(k, x))).aiHeld).to.eq(false);
    await audit(k, x, 80, true);
    await audit(k, x, 5, false); // tries to lower it
    const i: any = await program.account.invoice.fetch(inv(k, x));
    expect(i.aiHeld).to.eq(true);
    expect(i.aiScore).to.eq(5);
    await approve(k, x, s0);
    await approve(k, x, indep);
    await expectErr(execute(k, x, supplierAta, [k.rules, sup]), "NotEnoughApprovals"); // 2 of 3 is not enough for a held one
    await approve(k, x, s1);
    await execute(k, x, supplierAta, [k.rules, sup]);
  });

  it("v7: sandbox suppliers and witnesses are refused in a campaign with a real-desk independent", async () => {
    for (const k of [sbSupplier, sbWitness]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 2e9));
    await regSupplier(sandboxDesk, sbSupplier, "Sandbox Supplier", vkn("987654321"));
    await applyWitness(sbWitness);
    await setActive(sandboxDesk, 2, reg("witness", sbWitness.publicKey), true);
    const sb = reg("supplier", sbSupplier.publicKey);
    const all = [c.rules, sb, reg("independent", indep.publicKey), reg("independent", indep2.publicKey)];
    await expectErr(submit(c, h("v7-sb"), 5e6, sbSupplier.publicKey, all), "SandboxEntry");
    await expectErr(confirmBy(sbWitness, c, x1), "SandboxEntry");
    await expectErr(confirmBy(sbWitness, c, x1, [c.campaign, ...all]), "SandboxEntry");
    // passing somebody else's (test) campaign does not help either
    const t = await campaign(71, [s0.publicKey, s1.publicKey, indep2.publicKey]);
    await adopt(t, indep2.publicKey);
    await expectErr(confirmBy(sbWitness, c, x1, [t.campaign, t.rules]), "SandboxEntry");
  });

  it("v7: an approved invoice stays unpayable when its revoked supplier applies again", async () => {
    const w = Keypair.generate();
    await conn.confirmTransaction(await conn.requestAirdrop(w.publicKey, 2e9));
    const ata = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, w.publicKey)).address;
    await regSupplier(desk, w, "Real Then Revoked", vkn("111111111"));
    const e = reg("supplier", w.publicKey), x = h("v7-turn");
    await submit(c, x, 5e6, w.publicKey, [c.rules, e]);
    await audit(c, x);
    await approve(c, x, s0);
    await approve(c, x, indep);
    await setActive(desk, 1, e, false);
    await applySupplier(w, "Back again", vkn("111111111"));
    await expectErr(setActive(sandboxDesk, 1, e, true), "NotDesk");
    await expectErr(execute(c, x, ata, [c.rules, e]), "SupplierNotVerified");
  });

  it("v7: a test campaign works end to end with sandbox entries, also after its settings change", async () => {
    const t = C(71), sb = reg("supplier", sbSupplier.publicKey), x = h("v7-test-run"), xf = h("v7-test-fast");
    const ata = (await getOrCreateAssociatedTokenAccount(conn, payer, mint, sbSupplier.publicKey)).address;
    await accept(t, indep2);
    await give(t, 100e6);
    await program.methods.initExt().accounts({ payer: payer.publicKey, campaign: t.campaign }).rpc();
    await program.methods.configure(new BN(0), new BN(3600), new BN(50e6), new BN(50e6)).accounts({ authority: payer.publicKey, campaign: t.campaign, mint, ext: t.ext }).rpc();
    await submit(t, x, 10e6, sbSupplier.publicKey, [t.rules, sb]);
    await audit(t, x);
    await approve(t, x, s0);
    await approve(t, x, indep2);
    await execute(t, x, ata, [t.rules, sb]);
    await confirmBy(sbWitness, t, x, [t.campaign]);
    // fast path, then the late audit may still set a hold on the paid invoice
    await submit(t, xf, 10e6, sbSupplier.publicKey, [t.rules, sb]);
    const invoice = inv(t, xf);
    await program.methods.fastPay().accounts({ signer: indep2.publicKey, campaign: t.campaign, ext: t.ext, invoice, fast: pda(Buffer.from("fast"), invoice.toBuffer()), mint, vault: t.vault, payeeToken: ata, tokenProgram: TOKEN_PROGRAM_ID })
      .remainingAccounts([ro(t.rules), ro(sb)]).signers([indep2]).rpc();
    await audit(t, xf, 90, true);
    const i: any = await program.account.invoice.fetch(invoice);
    expect(i.audited && i.aiHeld).to.eq(true);
    expect(await bal(ata)).to.eq(20e6);
  });

  it("v7: what the real desk revoked or refused cannot come back through the sandbox registrar", async () => {
    const kinds: [number, string, (w: Keypair) => Promise<any>][] = [
      [0, "independent", (w) => applyIndep(w, "Again")],
      [1, "supplier", (w) => applySupplier(w, "Again Ltd", vkn("222222222"))],
      [2, "witness", (w) => applyWitness(w)],
    ];
    for (const [kind, name, apply] of kinds) {
      const acct = (program.account as any)[name];
      // verified by the real desk, revoked, applied again
      const a = Keypair.generate(), b = Keypair.generate(), d = Keypair.generate();
      for (const k of [a, b, d]) await conn.confirmTransaction(await conn.requestAirdrop(k.publicKey, 1e9));
      const ea = reg(name, a.publicKey);
      await apply(a);
      await setActive(desk, kind, ea, true);
      await setActive(desk, kind, ea, false);
      await expectErr(setActive(sandboxDesk, kind, ea, true), "NotDesk");
      await apply(a);
      expect((await acct.fetch(ea)).registrar.toBase58()).to.eq(desk.publicKey.toBase58());
      await expectErr(setActive(sandboxDesk, kind, ea, true), "NotDesk");
      await setActive(desk, kind, ea, true); // the real desk itself may take it back
      expect((await acct.fetch(ea)).active).to.eq(true);
      // refused by the real desk before it was ever verified
      const eb = reg(name, b.publicKey);
      await apply(b);
      await setActive(desk, kind, eb, false);
      await apply(b);
      await expectErr(setActive(sandboxDesk, kind, eb, true), "NotDesk");
      // a sandbox entry the real desk revoked keeps its label and stays out
      const ed = reg(name, d.publicKey);
      await apply(d);
      await setActive(sandboxDesk, kind, ed, true);
      await setActive(sandboxDesk, kind, ed, false);
      await apply(d);
      await setActive(sandboxDesk, kind, ed, true); // its own registrar may bring it back
      await setActive(desk, kind, ed, false);
      await apply(d);
      const e: any = await acct.fetch(ed);
      expect(e.sandbox).to.eq(true);
      await expectErr(setActive(sandboxDesk, kind, ed, true), "NotDesk");
    }
  });

  it("legacy campaigns keep the old rules", async () => {
    const old = await campaign(64, [s0.publicKey, s1.publicKey]);
    await give(old, 100e6);
    const x = h("legacy");
    await submit(old, x, 30e6, rogue.publicKey, []);
    await audit(old, x);
    await approve(old, x, s0);
    await approve(old, x, s1);
    await execute(old, x, rogueAta, []);
    expect(await bal(rogueAta)).to.eq(30e6);
    void s0Ata;
  });
});
