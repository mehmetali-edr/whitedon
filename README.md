![WhiteDon](docs/banner.png)

# WhiteDon

**Spending control for charities: money leaves the vault only for an invoice, to a registered supplier, after an independent signer approves it.**

Live: **[whitedon.vercel.app](https://whitedon.vercel.app)** (Solana devnet, no wallet needed to try it)

## Try to cheat it first

Open the [role sandbox](https://whitedon.vercel.app/sandbox#cheat). Your browser makes its own test keys, opens a test campaign, and plays a dishonest charity that sends an invoice to its own wallet. The program on Solana refuses it, and you get the link to the failed transaction. It takes about half a minute.

![The program refuses an invoice from the charity to itself](docs/screenshots/try-to-cheat-it.jpg)

> **Status**
> - Runs on Solana **devnet** with **test money** that has no value.
> - The campaigns, places, organizations and suppliers on the site are **samples**.
> - **No users and no charity partner yet.**
> - The charity, signers, independent signer, supplier and delivery witness of the sample campaigns are **test roles played by WhiteDon**. They show the rules, not real independence.
> - No supplier, independent signer or witness has been verified by the real desk yet. Every active registry entry is a labelled test entry.

## How a payment works

1. **Give.** A gift goes into the campaign's vault, a token account that only the program can move. The donor gets a receipt on chain.
2. **Invoice.** The charity posts a supplier's invoice, signed in its own wallet. The SHA-256 of the file goes on chain; the file does not.
3. **Check.** The AI Auditor reads the invoice, scores the risk and can put it on hold.
4. **Approve.** The campaign's signers approve or veto in their own wallets. The independent signer must be one of those who approve. One veto ends the invoice.
5. **Pay.** The program pays the supplier directly, never through the charity.
6. **Confirm.** A registered delivery witness confirms that the goods arrived, with the fingerprint of a photo.

| An invoice on hold | A finished payment |
| --- | --- |
| ![Invoice review with a hold](docs/screenshots/invoice-review.jpg) | ![A gift followed to the delivery](docs/screenshots/payment-trail.jpg) |

## What the program enforces

This is for campaigns on the current rules (`adopt_rules`). The site opens every new campaign on them. The program still accepts campaigns without them, and the old ones are in the site's archive.

- Only a supplier that is active in the registry can be paid. The charity and the signers can never be paid.
- Nothing is paid without the independent signer. The other signers cannot vote that signer out.
- A payout needs the campaign's threshold (2 of 3 on this site). An invoice on hold needs every signer.
- The same file cannot be invoiced twice **in one campaign**. A changed or re-saved copy has a new fingerprint, so the program cannot recognise it. The site and the AI Auditor look for such repeats, but that is a check, not a guarantee.
- When a campaign is closed or its deadline passes, invoices stop and donors can claim back their share of what is left.
- Test entries from the sandbox work only in test campaigns.

**Two exceptions to "audited first":**

- **Timeout.** If the AI Auditor has not answered in time (48 hours, or less if the campaign sets it), the invoice can be paid without an audit, but only if every signer approves.
- **Disaster fast path.** If a campaign turns it on, the independent signer alone can pay a small invoice before the audit: at most $500 per invoice and $2,000 per day. The audit comes afterwards.

## What still needs trust

- **One desk key.** One person holds the key that verifies independent signers, suppliers and witnesses.
- **One upgrade key.** One key can replace the program, and so its rules.
- **People can lie together.** A charity, a signer and a supplier who agree can still pass off a false invoice. The program checks who signed, not whether the goods were real.
- **WhiteDon's server.** It holds the AI Auditor key, the sample charity's key and the sandbox registrar. Demo mode also signs with test signer keys on the server. The desk key is not used by the server. Transactions the server signs are listed in the [server log](https://whitedon.vercel.app/audit-log).
- **Records off chain.** Organization approvals, purchase orders and invoice details are kept in WhiteDon's database. Some of them have a fingerprint on Solana.
- **No external security audit** has been done.

## What the AI Auditor can and cannot do

- It **can** raise the risk score and put an invoice on hold, so that every signer must approve.
- It **cannot** approve, pay, or remove a hold. The program does not let it.
- It checks prices, totals, repeats, split invoices, tax number format, and whether the file matches what was typed. The reference prices are demo data.
- It flags risk. It **does not prove that an invoice is true**, and it can be wrong.
- Fixed rules always run. A model (Google Gemini, or Claude) adds to them when a key is set. If the model fails, the rules decide alone.

## What changed since the hackathon

The first version was built for the Dev3pack Global Hackathon in November 2026. Since then:

- Registries for independent signers, suppliers and delivery witnesses, and a required independent signer.
- Refunds after a campaign closes, deadlines, signer replacement, an audit timeout and the capped fast path.
- Program v7 (25 December 2026): a hold can no longer be removed, and test entries stay out of real campaigns. See [the upgrade notes](docs/UPGRADE-V7.md).
- Signers use their own wallets. In the first version the server held their keys.
- The role sandbox, so anyone can play every role and try to break the rules.
- A verified organization can open a campaign and post its invoices from its own wallet. Purchase orders and hand-off codes still work only for the sample campaigns.

Old hackathon video, which shows the **first version** and not the current rules: [youtube.com/watch?v=BFYgi0y2Py4](https://www.youtube.com/watch?v=BFYgi0y2Py4). A new one is not ready yet.

## On chain

Program [`Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu`](https://explorer.solana.com/address/Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu?cluster=devnet) on devnet, written with Anchor in one file: [`programs/whitedon/src/lib.rs`](programs/whitedon/src/lib.rs). It has 25 instructions:

| Instruction | Who | What it does |
| --- | --- | --- |
| `create_campaign` | charity | Opens a campaign with 1 to 5 signers, a threshold and an auditor key |
| `adopt_rules` | charity | Puts a new campaign on the current rules, for good; needs a threshold of 2 or more |
| `accept_seat` | independent signer | Accepts the seat; nothing is paid before this |
| `donate` | donor | Moves a gift into the vault and writes a receipt; zakat only to disaster relief and scholarships |
| `submit_invoice` | charity | Posts an invoice, addressed by the fingerprint of its file |
| `audit` | AI Auditor | Writes the risk score; can add a hold, never remove one |
| `approve`, `veto` | signers | Approve, or stop the invoice for good |
| `execute` | anyone | Pays the supplier once every rule is met |
| `fast_pay` | independent signer | Pays a small invoice before the audit, within the caps |
| `confirm_delivery` | witness | Confirms that the goods of a paid invoice arrived |
| `init_ext` | anyone | Creates a campaign's settings account with the defaults |
| `configure` | charity | Sets the deadline, audit timeout and fast path caps |
| `propose`, `approve_proposal` | signers | Replace a signer or close the campaign, by threshold |
| `close_campaign` | charity | Closes its own campaign |
| `void_invoice` | anyone | Marks an open invoice of an ended campaign as void |
| `claim_refund` | donor | Takes back a share after the campaign ends |
| `apply_independent`, `apply_supplier`, `apply_witness` | applicant | Apply to a registry with your own wallet |
| `verify_entry` | desk or sandbox registrar | Verifies, refuses or revokes an entry |
| `init_config` | upgrade key | Sets the desk and the sandbox registrar, once |
| `set_desk` | desk | Hands the desk role to another key |
| `claim_badge` | donor | Claims a badge that cannot be transferred |

## Run it

You need Node 22 or newer.

```bash
cd app
npm install
cp .env.example .env.local   # optional: your own devnet RPC, a Gemini or Claude key
npm run dev                  # http://localhost:3000
```

The pages read the live devnet program. On the public RPC the first load is slow, so set your own RPC in `.env.local` if you can. Actions that WhiteDon's server signs (test dollars, the AI Auditor, funding a sandbox) need its devnet keys, which are not in this repository. Use the live site for those.

**Tests:** 40 for the app and 33 for the program, all passing on 25 December 2026.

```bash
cd app && npm test                    # app
```

```bash
# program: Linux or WSL with Rust, the Solana CLI, Anchor 1.2 and nvm
npm install
bash scripts/build.sh                 # on a fresh clone this makes a new program id and writes it into the code
bash scripts/test.sh --skip-build     # local validator, about 4 minutes
```

## Team

**Mehmet Ali Şinik (Mali)**, founder and developer. Computer engineering student at Çanakkale Onsekiz Mart University. [GitHub](https://github.com/mehmetali-edr). Solo for now.

## Next steps

1. Find a first charity partner and an independent accountant who is not part of WhiteDon.
2. Move the desk key and the upgrade key to a multisig.
3. Get an external security audit before any real money.
4. Record a new demo video.

## License

[MIT](LICENSE)
