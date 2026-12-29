# The program: rules, limits and instructions

The short version is in the [README](../README.md).

## What the program enforces

This is for campaigns on the current rules (`adopt_rules`). The site opens every new campaign on them. The program still accepts campaigns without them, and the old ones are in the site's archive.

- Only a supplier that is active in the registry can be paid. The charity and the signers can never be paid.
- Nothing is paid without the independent signer. The other signers cannot vote that signer out.
- A payout needs the campaign's threshold (2 of 3 on this site). An invoice on hold needs every signer.
- The same file cannot be invoiced twice **in one campaign**. A changed or re-saved copy has a new fingerprint, so the program cannot recognise it. The site and the AI Auditor look for such repeats, but that is a check, not a guarantee.
- When a campaign is closed or its deadline passes, invoices stop and donors can claim back their share of unspent general gifts. Unused zakat stays held; releasing it is not built yet.
- Test entries from the sandbox work only in test campaigns.

**Two exceptions to "audited first":**

- **Timeout.** If the AI Auditor has not answered in time (48 hours, or less if the campaign sets it), the invoice can be paid without an audit, but only if every signer approves.
- **Disaster fast path.** If a campaign turns it on, the independent signer alone can pay a small invoice before the audit: at most $500 per invoice and $2,000 per day. The audit comes afterwards.

## What still needs trust

- **One desk key.** One person holds the key that verifies independent signers, suppliers and witnesses.
- **One upgrade key.** One key can replace the program, and so its rules.
- **People can lie together.** A charity, a signer and a supplier who agree can still pass off a false invoice. The program checks who signed, not whether the goods were real.
- **WhiteDon's server.** It holds the AI Auditor key, the sample charity's key and a sandbox registrar that verifies test entries; the program lets those work only in test campaigns, which is what the samples are. On the samples the server also holds two of the three signer keys, but not the independent signer's, so it cannot complete a payout alone. Demo mode plays every role with test keys the server derives, the independent signer included, and only on test campaigns. The desk key is not on the server. Transactions the server signs are listed in the [server log](https://whitedon.vercel.app/audit-log).
- **Records off chain.** Organization approvals, purchase orders and invoice details are kept in WhiteDon's database. Some of them have a fingerprint on Solana.
- **No external security audit** has been done.

## What the AI Auditor can and cannot do

- It **can** raise the risk score and put an invoice on hold, so that every signer must approve.
- It **cannot** approve, pay, or remove a hold. The program does not let it.
- It checks prices, totals, repeats, split invoices, tax number format, and whether the file matches what was typed. The reference prices are demo data.
- It flags risk. It **does not prove that an invoice is true**, and it can be wrong.
- Fixed rules always run. A model (Google Gemini, or Claude) adds to them when a key is set. If the model fails, the rules decide alone.

## On chain

Program [`Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu`](https://explorer.solana.com/address/Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu?cluster=devnet) on devnet, written with Anchor in one file: [`programs/whitedon/src/lib.rs`](../programs/whitedon/src/lib.rs). It has 31 instructions:

| Instruction | Who | What it does |
| --- | --- | --- |
| `create_campaign` | charity | Opens a campaign with 1 to 5 signers, a threshold and an auditor key |
| `adopt_rules` | charity | Puts a new campaign on the current rules, for good; needs a threshold of 2 or more |
| `accept_seat` | independent signer | Accepts the seat; nothing is paid before this |
| `donate` | donor | Moves a gift into the vault and writes a receipt; zakat only to disaster relief and scholarships |
| `submit_invoice` | charity | Posts an invoice, addressed by the fingerprint of its file |
| `audit` | AI Auditor | Writes the risk score; can add a hold, never remove one |
| `approve`, `veto` | signers | Approve, or stop the invoice for good |
| `approve_signed` | signers | Approves and records who approved, so a replaced signer's approval does not count for the new one |
| `execute` | anyone | Pays the supplier once every rule is met |
| `fast_pay` | independent signer | Pays a small invoice before the audit, within the caps |
| `confirm_delivery` | witness | Confirms that the goods of a paid invoice arrived |
| `init_zakat_ledger` | anyone | Opens the ledger that counts the campaign's zakat spent |
| `tag_asnaf` | charity | Tags a pending invoice with a recipient class (asnaf), only before any approval; zakat pays only tagged invoices |
| `confirm_receipt` | recipient | Confirms receipt with the recipient's own wallet |
| `issue_receipt_code` | witness | Stores the fingerprint of a one-time code for a recipient without a wallet |
| `redeem_receipt_code` | anyone, for the recipient | Redeems the code; then the receipt counts as confirmed |
| `init_ext` | anyone | Creates a campaign's settings account with the defaults |
| `configure` | charity | Sets the deadline, audit timeout and fast path caps |
| `propose`, `approve_proposal` | signers | Replace a signer or close the campaign, by threshold |
| `close_campaign` | charity | Closes its own campaign |
| `void_invoice` | anyone | Marks an open invoice of an ended campaign as void |
| `claim_refund` | donor | Takes back a share of the unspent general gifts after the campaign ends; zakat stays held |
| `apply_independent`, `apply_supplier`, `apply_witness` | applicant | Apply to a registry with your own wallet |
| `verify_entry` | desk or sandbox registrar | Verifies, refuses or revokes an entry |
| `init_config` | upgrade key | Sets the desk and the sandbox registrar, once |
| `set_desk` | desk | Hands the desk role to another key |
| `claim_badge` | donor | Claims a badge that cannot be transferred |
