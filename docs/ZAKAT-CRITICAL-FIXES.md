# Zakat critical fixes (v9.1 review)

Branch `zakat-critical-fixes`, cut from `zakat-demo` on 28 December 2026. Local only: nothing was pushed, merged or deployed, and the program was not changed or upgraded.

The review looked at commit b40a71d. These fixes sit on top of the later `zakat-demo` work (the zakat demo, goods proofs, Give quietly, the design pass, the phone and dark-theme fixes), so none of that work is lost.

Each claim was checked in the code first. Campaign 3000000006 was also read on devnet, read-only. All six claims held.

## What was wrong, and what changed

| ID | Problem | Root cause | Fix |
|---|---|---|---|
| P0-01 | Zakat shown as spent when the zakat ledger says 0 | `impactFor` and `spentFeed` split every paid invoice over all gifts by `amount / raised`. That ignored the program's two funds and gave past payouts to later gifts. | `lib/fundAccounting.ts` is now the one module for these figures. It gives verified per-fund totals (from the zakat ledger) and a per-gift estimate (see below). It returns `null` when the ledger could not be read. Impact, the spending bell, Track, the zakat report, org zakat, public impact, ledger, the campaign page and the receipt path all use it. |
| P0-02 | A demo payment counted as personal zakat | The personal statement treated every unclaimed kind-1 gift as verified. It never claimed the demo track's receipts. A demo receipt that failed to save therefore became "verified". The demo track also wrote the person's saved list, nisab method and madhhab. | See "P0-02 in detail" below. |
| P0-03 | Second instalment refused ("more than 2.5%") | Every payment checked the fixed estimate against today's balance. Commit also overwrote the estimate with whatever the client sent. | `lockEstimate` (`lib/zakatMatch.ts`) checks the first estimate against the declared wealth and then fixes it. Later payments use the fixed amount and are not checked against the balance again. A different estimate is refused. The period stores an `assessment` (period, person, time, wealth, nisab, method, madhhab, result, rate, calculation version, price sources). A new period never hides what an earlier one still owes (`periodHistory`). |
| P0-04 | Silver at a fixed $42/oz shown as "CoinGecko" | One source label covered both metals, and a fixed silver fallback filled the gap. | See "P0-04 in detail" below. |
| P1-05 | Allocation and payment amount bugs | `Math.max(1, goal - raised)`; USDC campaigns weighted 0; typed rows did not re-balance; the sadaqah amount was shown without a campaign; the ATA instruction was dropped for the second mint; `slice(0, 8)` cut lines silently. | See "P1-05 in detail" below. |
| P1-06 | 300 zakat shown as refundable; vault 120 after full refund | `refundShare` ignored the kind and the v9 rule. `publicTotals.vault` was `raised - spent`. | `lib/refundEligibility.ts` mirrors `claim_refund` and `take_snapshot`. Its statuses are `eligible`, `already_refunded`, `held_for_review` ("Unused zakat is held for review."), `not_eligible`, `campaign_active` and `unknown`. The vault is now `raised - spent - refunded` everywhere. The refund button shows only for `eligible`. |

### P0-01 estimate

What one gift paid for is an estimate. Each payout is shared among the gifts of its fund that were already in the vault, in proportion to what each one still held.

The estimate is replayed in time order. It must match the ledger, or that fund gets no estimate.

### P0-02 in detail

- **Statement for "Me":** the demo track's receipts now count as other people's receipts.
- **Demo receipts on the personal track:** they show as `demo` and are not counted.
- **Gifts with no receipt:**
  - At `prepare`, the server remembers each zakat-wallet payment's memo, keyed by its track.
  - `GET /api/zakat?classify=` reads the gift's transaction memo. That gives an exact answer: `page`, `demo`, `pending` (receipt not saved) or `other`.
  - Only a checked `page` gift counts as verified. An unchecked gift or an API error leaves it as "needs review".
- **Demo track storage:** the demo track has its own `localStorage` slot (`…:demo`) and its own madhhab key.
- **Starting a period:** a demo hawl can only start on the demo track.
- **Fresh state:** the wallet and the track are part of the React key, so switching remounts the page with fresh state.

### P0-04 in detail

`lib/metalPricing.ts` handles each metal on its own:

- **States:** `live`, `stale`, `unavailable`, `manual` and `demo`. Each price has a source, a fetch time and a publish time.
- **Input checks:** HTTP status, JSON, `null`, `NaN`, `Infinity`, negative and zero values.
- **Live versus stale:** Pyth prices are live for up to 72 hours (weekend markets). CoinGecko prices are live for up to 6 hours.
- **Missing prices in the calculation:** `calcZakat` gives no nisab without the chosen metal's price. Its status is then `unknown`, never "no zakat due". Holdings in an unpriced metal are listed for review, and the status becomes `at-least`.
- **Manual prices:** a price you type in is labelled "entered by you". It is used only when no live price exists.
- **Demo prices:** only the demo track uses them.
- **Paying:** an estimate cannot be fixed, and payment is off, until the valuation is complete. The calculator and the wallet share one hook (`useMetals`).

### P1-05 in detail

`lib/zakatAllocation.ts` holds the allocation rules:

- **Remaining need:** `remainingNeed = max(0, goal - raised)`, so a campaign at or past its goal gets nothing.
- **Which campaigns are suggested:** only campaigns that are open, verified and reviewed. Samples are suggested only in demo.
- **Tokens:** a token the wallet does not hold is never suggested.
- **Typed amounts:** they stay as typed, and the rest is shared again among the other campaigns (water-filling in whole cents).
- **Unplaced amount:** what no campaign can take is shown, not forced on anyone.
- **Overpaying:** zakat above what is left needs its own confirmation. It is never turned into sadaqah.
- **Sadaqah:** it needs a campaign.
- **More than 8 campaigns:** the payment is refused, both in the plan and on the server.

`buildPlan` makes one plan. The button, the summary, the balance checks per mint, the preflight, `buildPlanTx` (one ATA per mint, consecutive donation records), the signed record and `matchSplits` all read it. `matchSplits` now also refuses a zakat gift that the transaction holds but the record leaves out.

## Before and after

| Case | Before | After |
|---|---|---|
| Campaign 3000000006: zakat attributed as spent | $86.87 over three zakat gifts | $0.00 (the zakat ledger says 0). The $150 payout goes to the $200 general gift. |
| $100 demo payment | Could show as $100 verified in the personal statement | $0 personal; $100 in the demo statement |
| $500 zakat paid as $100 + $400 | The second payment was refused (19,900 × 2.5% = 497.50 < 500) | Both go through; $0 left |
| 1,000 g silver, no live silver price | $33.75 zakat, "CoinGecko", no review | No result ("unknown"), silver listed for review, payment off until a price is live or typed in |
| $100 left, B typed as 100 | $200 could be paid | A falls to $0, total $100 |
| 300 zakat in a closed campaign | "Take back $300" shown (the program refuses it) | "Unused zakat is held for review.", no button |
| Raised 200, spent 80, refunded 120 | Vault $120 | Vault $0 |

## Tests

| Suite | Before | After |
|---|---|---|
| App (`cd app && npm test`) | 89 | 144 (55 new: 16 in `tests/fund-accounting.test.mts`, 39 in `tests/zakat-critical.test.mts`) |
| Program (`bash scripts/test.sh --skip-build`, local validator) | 46 | 46 passing (unchanged program, run on 28 Dec 2026) |

One existing test was changed on purpose: `tests/zakat-fixes.test.mts` ("$100 zakat + $100 general gift…"). A campaign-page zakat gift now counts as verified only once the server has checked its transaction. The test now passes that check, and it also asserts that an unchecked gift stays out of the total.

Typecheck (`tsc --noEmit`) and `npm run build` pass.

## Compatibility

- **Program:** not changed. There is no new account and nothing for the program to migrate.
- **Server records:** new fields (`assessment`, `zakatLedger`, the intent and classification keys) are optional.
  - Periods that already hold an estimate keep it.
  - Older receipts keep their status.
  - Older demo receipts on the personal track stay visible, labelled demo.
- **Browser data:** existing `localStorage` data is untouched. The demo track starts with an empty list of its own.
- **Old campaigns:** snapshots taken under older rules use the pool and base they stored, as the program does.
- **Cached chain state:** state cached before this change has no `zakatLedger`. Zakat campaigns there show "not known" until the next read.

## Remaining risks

- **Payment time:** the per-gift estimate uses the last approval as the payment time. Invoices from before v9 have no approval records, so their posting time is used. Where the replay does not match the ledger, no estimate is shown.
- **Page-gift check:** this needs devnet RPC reads, two per unclaimed gift, cached once settled. On a slow RPC these gifts stay "needs review" until the check succeeds.
- **Reconciling missing receipts:** a "pending" receipt (paid, not saved) is shown but not restored automatically. Restoring it needs a separate, explicit step.
- **Stale threshold:** the 72-hour Pyth limit is a product choice for weekend markets. It is not a religious rule.
- **Shared store:** previews share the production Upstash store. The new keys (`zakat-intent:*`, `zakat-class:*`, `zakat-tx:*`) are additive.

## Deployment

- **Frontend and server:** yes, the Next.js app.
- **Program upgrade:** no.
- **Data migration:** no.
- **Before release:** a preview and the usual go-live approval. Nothing has been deployed.
