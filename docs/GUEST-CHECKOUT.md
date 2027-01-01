# Card giving without a wallet (test)

Branch `dubai-pay`. **This is a preview only. No real money moves.**

## What is in it

1. **AED and gold karats**
   - AED is a display currency next to USD, TRY, EUR and GBP.
     - The ECB publishes no dirham rate, so the site uses the dirham's fixed peg to the US dollar: 3.6725, held since 1997 by the Central Bank of the UAE.
     - It is labelled as a peg wherever it appears.
     - Amounts are rounded to the fils before display.
   - Gold is entered by karat: 24, 22, 21 or 18.
     - Each karat counts as its pure-gold weight: grams × karat ÷ 24, to the milligram. For example, 24 g of 22k is 22 g pure.
     - Lists saved before karats existed keep their meaning: their gold is read as 24k.
     - The nisab options are unchanged: 85 g, 80.18 g and 595 g.
2. **Tracking link, WhatsApp and QR**
   - After a gift there are three buttons: "Copy link", "Send on WhatsApp" and "QR code".
     - "Send on WhatsApp" opens `wa.me` with the text filled in. The site sends nothing itself.
     - The text never holds an amount or a wallet.
   - The public link opens the public track page and shows nothing more than that page does.
   - Quiet gifts get no share prompt. Their giver, signed in, can make a private family link:
     - The link shows the amount, never the wallet.
     - It lasts 7, 30 or 90 days, and the giver can turn it off.
     - It carries a 32-byte random token. The server keeps only the token's SHA-256.
     - A receipt address or a short reference alone opens nothing private.
3. **Card payment test**
   - It takes zakat or sadaqah in AED for one sample campaign, "Scholarships for 40 engineering students".
   - Payment pages are reached from that campaign's page and from `/pay-card`.
4. **Four-step tracking with fees**
   - The steps are Paid, Settled to the charity, Allocated to the scholarship and Delivered. Each step has its own evidence, source and time.
   - A missing step says what it is waiting for and who provides it.
   - The page shows the gross amount, any refund, the fee and the net amount to the charity.
   - Every screen in this flow, the record and the QR page carry a "Test" label.

## Where people find it

A "Pay by card or Aani" button ("No wallet needed") sits wherever people pay: under the calculator result next to "Pay my zakat", in the zakat wallet's Next box before a wallet is connected and at the pay step, in the scholarship campaign's give box, on the home page next to "Pay my zakat", and on /sadaqah. The buttons ask `/api/payments/status` and show only when card payments are open, so none appear in production by default.

From the calculator (or the zakat wallet's pay step) the zakat due is handed to /pay-card in sessionStorage (`whitedon-card-prefill`, read once, 30 minutes), never in the URL. Only the purpose and the amount travel, converted to AED at the 3.6725 peg; the person can change it before confirming, and the server still fixes the final terms.

## Aani (simulated)

Aani, the UAE's instant bank payment, is a second method next to Card. It is simulated and not connected to Aani:

- the same quote, record, verification, receipts and tracking as card; only `terms.method` differs;
- the simulated screen says "Request sent to your bank app", counts down 2 minutes, and offers approve, decline and no answer. It asks for nothing: the mobile number shown is a made-up one;
- the request expires after 5 minutes. An approval before then counts once, even after the countdown (late approval). After expiry it can no longer be approved;
- closing the tab is safe: the payment page offers "Open the request again" for the same order, and nothing opens a second charge;
- payments above AED 50,000, the published general Aani limit, are not offered Aani (this test is capped at AED 10,000 anyway);
- no Aani fee is claimed: it shows as "not known yet".

The N-Genius adapter refuses Aani with a marked stub until its order fields are built and tested.

## Who can move a test payment

The browser that creates a payment gets an httpOnly cookie (`wd-pay-owner`, path `/api/payments`, 30 days); the record keeps only its SHA-256. Only that browser can answer the simulated page and use the demo controls. Anyone with the link can follow the payment but cannot move it.

## Every state has a way on

The payment page always shows a "Next:" line with one button (`lib/payments/next.ts`): waiting → open the same order again; unknown → check again; declined, cancelled, expired, refunded, charged back or under review → start a new test payment; paid → who does the next step and, in the demo, which control moves it; delivered → back to zakat. A paid payment also offers copy link, WhatsApp and QR for its page. An unknown reference gets its own page.

## Payment flow

1. The person chooses zakat or sadaqah and an amount.
2. `POST /api/payments/quote`: the server fixes the terms and keeps them for 30 minutes as a one-time quote. The terms are:
   - campaign, recipient and purpose;
   - the amount in fils (1,000 AED = 100000);
   - the currency;
   - an example fee.
3. The person sees those terms and confirms. Changing the amount or the purpose means a new quote and a new confirmation.
4. `POST /api/payments/create { quoteId }`: one payment record and one provider order are created. The client sends only the quote id, so it cannot change the terms.
5. The person pays on the provider's own page. WhiteDon never sees a card number or CVV.
6. Back on `/pay-card/return?ref=…`. This page proves nothing on its own: it asks the server to check.

**Verification.** The return page, the webhook (`POST /api/payments/webhook`) and polling (`GET /api/payments/{id}`) all call one function, `verify()`:

- It reads the order from the provider. It never trusts a request body.
- It checks the outlet, order reference, type (PURCHASE), amount and currency against the stored terms. A mismatch sets "needs review" and issues no record.
- It maps the provider's state:

  | Provider state | Our state |
  |---|---|
  | STARTED, AWAIT_3DS, AUTHORISED | pending (an authorisation is not a completed charge) |
  | CAPTURED, PURCHASED | succeeded |
  | FAILED | failed |
  | REVERSED | cancelled |
  | refunds on a completed payment | refunded_partial or refunded |
  | a chargeback | chargeback |
  | anything else | unknown |

- It is idempotent: the same event twice changes nothing.
- A state never goes back: a late "pending" after "succeeded" is ignored.
- Each update runs under the record's lock (`update()` in `lib/store.ts`), so one payment gets one record and one receipt number.

**What a card payment is not.** It is never shown as a Solana donation. It has no signature, is not in the vault and is not in the on-chain totals. It is not linked to a zakat period in the zakat wallet unless the browser that made it counts it toward the practice period (see below), and the pages say so. The record is a "test payment record", not the charity's official receipt.

## Data

All records of this work are stored under the key prefix `GUEST_STORE_PREFIX` (default `dubai-preview:`). Previews share the live Upstash store, and this keeps these records apart from live data.

| Key | What it holds |
|---|---|
| `dubai-preview:pay-quote:<id>` | the terms, expiry, and which payment used the quote |
| `dubai-preview:pay:<id>` | the payment record: terms, state, refunds, review reason, receipt number, the three later steps, events |
| `dubai-preview:pay-order:<provider ref>` | payment id |
| `dubai-preview:sim-order:<ref>` | the simulated provider's order |
| `dubai-preview:share:<sha256>` | a private link: receipt, giver, created, expires, revoked |
| `dubai-preview:shares:<wallet>` | the giver's list of private links |

Nothing is written to any campaign, and no gift is made.

Every demo payment key (quote, payment record, order index, simulated order) expires 90 days after its last change; they are refreshed together, so none is left behind. Expiry is only ever set on keys under this prefix (`demoTtl` refuses any other key). An expired reference shows "Test payment not found".

## What is simulated

- **The payment page.** While no N-Genius keys are set, a simulated page (`/pay-card/simulated/{ref}`) stands in for the provider. It says so, asks for no card details, and offers success, decline and cancel.
- **The fee.** It is an example (2.75% + AED 1.00), labelled as such, until a provider quotes one.
- **Settlement, allocation, delivery, refunds and chargebacks.** These change only through the "Test controls" on the payment page. Those controls exist only for simulated payments outside production.

## Environment variables

Put keys straight into Vercel (Settings → Environment Variables, Preview first). Never paste them into chat or a file.

| Name | What it is |
|---|---|
| `NGENIUS_API_KEY` | the service account API key from the N-Genius portal (sandbox first) |
| `NGENIUS_OUTLET_REF` | the outlet reference |
| `NGENIUS_API_BASE` | optional; defaults to `https://api-gateway.sandbox.ngenius-payments.com` |
| `NGENIUS_WEBHOOK_SECRET`, `NGENIUS_WEBHOOK_HEADER` | optional; a custom header value set in the portal's webhook settings. The body is still never trusted. |
| `GUEST_PAYMENTS` | `on` / `off`. Payment pages are off in production unless this is `on`. |
| `GUEST_STORE_PREFIX` | the key prefix above. Only `dubai-…:` or `guest-…:` names are accepted; anything else stops the server. Use `dubai-demo:` for a production demo |
| `GUEST_DEMO_CONTROLS` | `on` / `off`. The demo controls (later steps, refunds, chargeback) are off in production unless this is `on`; either way only the browser that made the payment can use them |

The N-Genius calls are in `lib/payments/providers.ts` (token, create order, read order). They follow the public API as we understand it and have not been run against a sandbox yet. The refund list under `cnp:refund` is marked ASSUMPTION in the code.

## What a real launch depends on

- **The charity:**
  - a licensed charity able to take zakat in the UAE (permits from the relevant authority, for example IACAD in Dubai);
  - its own merchant account, or a provider contract that settles to it;
  - an agreement on fees and receipts.
- **The provider:** a signed N-Genius (or other) contract with live keys, real fee quotes, settlement reports and webhook settings.
- **A scholar:** a review of how zakat is taken by card (fees, refunds, timing, which campaigns qualify). WhiteDon makes no religious ruling.
- **Data:** the key prefix moves to a live namespace, a retention policy is set, and a privacy notice is written for guest payments.
- **The official receipt:** the charity issues it. WhiteDon's record stays a payment record.

## Tap (test mode) and porting to the new interface

**What is connected.** With `TAP_SECRET_KEY` set to a Tap **test** secret key (`sk_test_…`), card payments go to Tap's own hosted test page; a `sk_live_` key is refused in code and the card falls back to the simulation. N-Genius, when its keys are set, still wins; Aani stays simulated. `/api/payments/status` says which one is in use (`provider`, `providerNote`). The key is passed only to a preview deployment (`vercel deploy -e TAP_SECRET_KEY=…`), never in git, never `NEXT_PUBLIC_`, never in project settings.

**What goes to Tap.** The amount and AED, a placeholder customer (Test Donor, test.donor@example.com), an opaque order reference (`wd-…`), and the return and webhook addresses on our host. No name, email, phone, payment id, tracking token or tracking link.

**How it is trusted.** Tap returns to `/pay-card/return?tap_id=chg_…`. `/api/payments/by-order` turns the charge id into our payment only for the browser that started it (owner cookie). The server then reads the charge from Tap and accepts it only when the charge id, our order reference, the exact amount in fils, AED, `live_mode: false` and `CAPTURED` all match; anything else goes to review with no receipt. Tap's webhook (`/api/payments/webhook?provider=tap`) is checked with the documented `hashstring` (HMAC-SHA256 with the secret key) and then only triggers the same read. Return, webhook and refresh land on one record. Tap's statuses map as: INITIATED → pending; CAPTURED → paid; DECLINED, FAILED, RESTRICTED → failed; CANCELLED, ABANDONED, VOID, TIMEDOUT → cancelled; UNKNOWN → stays pending and is checked again. Refunds of Tap payments are not wired: the demo refund and chargeback controls show on simulated payments only. The fee stays the marked example (Tap returns no fee on the charge).

**Screens a new design must keep, with the code behind them** (logic lives in `lib/payments/*` and the API; pages only render):

| Screen | Must show | Behind it |
|---|---|---|
| Pay by card button (home, calculator, wallet, campaign, sadaqah) | only when payments are on; "test, no real money" | `components/CardPayButton.tsx` (`useCardPayments`, `useCardProvider`), `/api/payments/status` |
| `/pay-card` choose and review | Card / Aani; amount in AED with the USD source; the fee marked as an example; which provider is in use; with Tap, `components/TapTestCard.tsx` next to the button | `lib/payments/prefill.ts`, `/api/payments/quote`, `/api/payments/create` |
| Tap's page | (Tap's own; we show nothing there) | `lib/payments/tap.ts` |
| `/pay-card/return` | "Checking the payment…", then a clear message if it cannot be found | `/api/payments/by-order`, `/api/payments/[id]` |
| `/pay-card/[id]` tracking | state (Paid / Pending / Failed / Cancelled / Needs review / Unknown), the 4 steps, the money table, the Next line with one action, test controls for the owner only, the step-by-step history | `/api/payments/[id]`, `/api/payments/[id]/test`, `lib/payments/next.ts` |

**Texts that must stay:** the **Test** label on every payment screen; "No real money"; "Test payment on Tap's test page. No real money. Use a test card, never your own card"; "Not a Solana donation: it is not in the campaign's vault or its totals on Solana…"; "This is not the charity's official receipt"; the example-fee note; no Tap logo and no claim of partnership or approval.

**When Tap cannot make the order** (unreachable, timed out, refused): no Tap charge exists, so the confirmed quote is released and the page offers "Use the simulated card instead" for the same amount. It is never chosen automatically. A pending Tap payment also offers "Use the simulated card instead (new order)" (`/pay-card?sim=1`). The tested card list holds only the card Tap approved in AED with the shared test key (Mastercard 5123 4500 0000 0008, 01/39, CVV 100) and the decline example; Tap's Visa 4508 7500 1574 1019 was declined with code 515 and is left out. The floating assistant is hidden on `/pay-card` pages.

## Counting a test payment toward the practice period

Branch `zakat-period-link`. A completed zakat payment by card or Aani stays separate until two things are proven together:

1. **This browser made it:** the httpOnly owner cookie, which reaches only `/api/payments/*`.
2. **The signed-in wallet holds the period:** its session, plus a wallet signature over the match record.

Then `POST /api/payments/[id]/zakat-match` stores one match record: the payment to exactly one wallet, person (track) and period. The record holds the AED amount, the USD amount and the fixed peg (3.6725). The receipt itself is not changed.

**Test money.** It reduces only the practice (demo) period. A personal period is refused, and the page says so.

**Once per payment.** Two requests at the same time make one match. A second period, person or wallet is refused.

**Corrections.** A partial refund, a full refund or a chargeback appends a correction, once per event. The correction puts back the right part of what is left, and nothing is overwritten or deleted.

**Where it is stored.** Keys `<GUEST_STORE_PREFIX>zmatch:<payment>` and `zmatch-idx:<wallet>:demo`, with the same 90-day expiry as the payment. Code: `lib/zakatLink.ts` (rules) and `lib/zakatLinkServer.ts`.

## Settlement simulation (test)

A guest payment can be confirmed as **AED only** (the default: nothing on Solana changes) or as a **settlement simulation**, where a separate partner test key funds the campaign vault once with test tokens on a test program after the payment is verified. It is refused in today's production configuration. See [SETTLEMENT-SIMULATION.md](SETTLEMENT-SIMULATION.md).

## Three ways to pay

- **Solana wallet**: the donor's own wallet signs the donation on the campaign page. Zakat and sadaqah.
- **Card** (test): `/pay-card`. N-Genius when its keys are set, else Tap test mode when a Tap test key is
  set, else the simulation. No button names N-Genius while it is inactive.
- **Aani** (simulated): `/pay-card`, a labelled deterministic simulator (approve, decline, expire).

The phone link and QR (Blink, the KIND.gift-style page) are **general giving**, not zakat. Zakat goes
through `/zakat/pay`, which checks it against the practice period first.

## Provider answers (tested with fixtures)

`lib/payments/ngeniusModel.ts` reads the N-Genius create answer (reference + https payment page), the
order query (payment state, refunds under `cnp:refund`, failed refunds ignored, our merchant reference)
and error answers (401/403 credentials, 404 unknown order, 409 reference used, 400/422 refused with
its code, 5xx "nothing was charged by this call"). Error texts never repeat the raw body.
`tests/guest-b.test.mts` checks them against fixtures shaped like the documented API. An open order is
asked again every 5 s for a minute, then every 15 s for three minutes, then only with "Check again".

## Payment links and share links

- A **payment link** (`/pay-card?campaign=<slug>`) asks someone to pay.
- The **tracking link** (`/pay-card/<id>`) is private to the person who paid: keep it.
- A **share link** (`/pay-card/s/<token>`) shows one finished payment without its tracking id, owner
  controls or settlement detail. The owner makes it, can make several and can revoke each one (the link
  stops working at once). The message preview names the campaign and amount only if the owner ticks the
  box; otherwise it is generic. The public reference on it is the receipt number's last 8 characters.
- Give quietly keeps working: a quiet gift's share panel never shows a name.

## Bank transfer (IBAN) test

`lib/payments/iban.ts`: every expected transfer gets a unique reference (`WD` + 8 characters + 2 check
digits, so a typo is caught). A synthetic bank statement (CSV: id, date, amount, currency, text) is
matched by reference and exact amount in AED; every other line goes to a review queue with its reason
(no reference, a typo, not ours, already paid, a wrong amount or currency, the same line twice). The
IBAN shown in tests is made up; no bank is connected and no transfer is read.

## Closed for now (no buttons)

| Way | Closed because | What opens it |
| --- | --- | --- |
| Google Pay | needs a live merchant with the provider and Google's approval of the domain | N-Genius or Tap live keys with Google Pay enabled, the domain verified, a production review |
| Apple Pay | needs an Apple merchant id and the domain file served from this site | an Apple Developer account, the merchant id and certificate with the provider, the domain verified |
| Real conversion to USDC | needs a licensed partner to hold AED and release USDC | a signed agreement with a regulated on-ramp, its live API, and a key that is not in this app |

## Who checks what

| What | Checked by |
| --- | --- |
| The card was charged, refunded or charged back | the provider (its order state), read by the app |
| The donation is in the campaign vault, for the right campaign, token and amount | the chain, read by the app (final, then verified) |
| One donation is paid once; a second success is a duplicate for refund | the app (intent, first success wins) |
| A settlement that did not match, a duplicate, a refund after settlement | a person (the review queue) |
| What the charity spends | the campaign's signers and auditor on chain |

After a crash the app picks up where it stopped: each step is saved before the next, the signed
transaction is saved before it is sent, and a restart looks for it on chain before building another.
