# Zakat payments and periods (R02)

Branch `zakat-period-link`. On `/zakat/pay` the giver says what a payment counts toward. Nothing is preselected, and nothing is inferred from the amount, the date, a link or the payer.

| Choice | Record | What it changes |
|---|---|---|
| Count it toward my current zakat period (or my practice period) | the zakat wallet's `pay` record, in the same transaction as the gift (memo `whitedon:zakat:<sha>`) | what is left of that period |
| Record it as a separate payment | none: a one-time zakat gift, as before (no sign-in) | no period |
| Pay for someone else: their period | `pay` record under that person's hash | only their period, never the payer's |
| Pay for someone else: separate | new `once` record under that person's hash (memo `whitedon:zakat-once:<sha>`) | no period; the statement shows it under that person, not under Me |

## Before paying

- **Who can pay toward a period.** A period needs the connected wallet, signed in, and a period whose lunar year is complete and whose estimate is fixed. The estimate is fixed by the first payment or declaration in the zakat wallet.
- **When it is refused.** Otherwise the page says exactly why and links to the zakat wallet. There is no rule for paying early.
- **The review.** It shows the campaign, the intention, the person, the period (its number and dates), the amount, what is left now and what is expected to be left after. Every number comes from the server (`link-review`).
- **More than what is left.** This needs an explicit confirmation.

## The draft

- **Where it lives.** The draft is kept in the tab (`sessionStorage`, never in the URL). It holds the choice, the person and the period id.
- **Changes.** A change of wallet, person, period, program, campaign, amount or choice clears the confirmation.
- **Another wallet.** A draft made with another wallet loses its choice, and the page says so.
- **Old drafts.** Drafts in the old format still load.

## On the server (`lib/zakatLinkServer.ts`)

**Checks.** `link-prepare` and `link-recheck` check these, the recheck just before the signature:

- the campaign is open and its organization verified;
- it is in the zakat category;
- it has an eligibility review, or is a labelled sample;
- its remaining need;
- the period id is still current;
- the amount.

Ownership is the signed-in wallet.

**Saving the receipt.** A payment that is already on chain is never dropped. If the period changed in the meantime, it is saved as "needs review" and counted nowhere. After an uncertain confirmation, the page offers "Check this transaction and save the receipt", not a second payment.

**What a direct call to the program cannot enforce.** The program knows only campaigns and donations. These are kept in the signed records and checked here:

- the person;
- the period;
- the fixed estimate;
- the eligibility review;
- "more than what is left";
- the guest match.

The program itself still refuses zakat for campaigns outside the zakat categories and for closed campaigns.

## Fixing the period's amount without paying

"Count it toward my period" needs the period's amount fixed first. When the year is complete and every
price is known, the zakat wallet offers "Fix this period's amount": one signed memo
(`whitedon:zakat-fixed:<sha>`), no payment and no receipt. It fixes the same estimate and assessment a
first payment would; saving the same transaction again changes nothing. After that, 500 due and 200
counted from the one-time page leaves 300, from the first payment on.

## A payment waiting for its receipt

Every signed payment on the one-time page, a separate one for yourself included, is kept in the tab
with its signature and blockhash limit until the chain settles it. While it waits, no new payment can
start. "Check this transaction" asks the chain: landed (the receipt is saved), failed, or never landed
and its blockhash has expired (finalized block height past the limit). Only the last two free the page.

A payment, a separate payment for someone else, a declaration or a fixed amount is timed by its own
block: its record's hash is in the signed memo, so a receipt saved a day later is still kept, as long
as the transaction was signed within 15 minutes of the record. Other records keep the check against now.

## Data

- **New optional fields.** Receipts gain `once`, `review` and `reviewPeriod`, all optional. The code on `main` reads the same records.
- **Guest matches.** Card and Aani matches sit under the guest work prefix (see `GUEST-CHECKOUT.md`).
- **No migration.** No existing record is rewritten.

## Refunds of zakat on chain

v9 refunds only general gifts when a campaign closes. Zakat stays held, so no on-chain zakat refund can reach a period.

Whether a refunded zakat payment should reopen what is due is a religious question. WhiteDon does not choose a rule for it.
