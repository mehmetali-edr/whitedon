//! WhiteDon: every donation is traceable to the invoice it paid.
//!
//! Solidity map, for readers coming from EVM:
//!   contract storage      -> separate accounts (Campaign, Donation, Invoice)
//!   msg.sender            -> a `Signer<'info>` in the accounts struct
//!   modifier              -> `#[account(...)]` constraints, checked before the body runs
//!   IERC20.transferFrom   -> `token_interface::transfer_checked` CPI
//!
//! Money flow: donor -> campaign vault (PDA-owned token account) -> supplier,
//! and the second hop only happens when an invoice has
//!   1. been looked at by the campaign's AI Auditor key,
//!   2. collected enough signer approvals (all signers if the Auditor held it),
//!   3. not been vetoed by any signer.
//! The Auditor key can never move funds or approve; it can only raise the bar.
use anchor_lang::prelude::*;
use anchor_spl::token_interface::{self, Mint, TokenAccount, TokenInterface, TransferChecked};

declare_id!("Gu1yUXDiByD1bJc32mCkzHESejatt8qFYgDcfuU3RGdu");

pub const MAX_SIGNERS: usize = 5;

#[program]
pub mod whitedon {
    use super::*;

    #[allow(clippy::too_many_arguments)]
    pub fn create_campaign(
        ctx: Context<CreateCampaign>,
        id: u64,
        category: u8,
        urgent: bool,
        goal: u64,
        title: String,
        signers: Vec<Pubkey>,
        threshold: u8,
        auditor: Pubkey,
    ) -> Result<()> {
        require!(category < 6, WdError::BadCategory);
        require!(goal > 0, WdError::ZeroAmount);
        require!(title.len() <= 64, WdError::TooLong);
        require!(!signers.is_empty() && signers.len() <= MAX_SIGNERS, WdError::BadSigners);
        require!(threshold >= 1 && (threshold as usize) <= signers.len(), WdError::BadSigners);
        for (i, s) in signers.iter().enumerate() {
            require!(!signers[..i].contains(s), WdError::BadSigners);
        }

        let c = &mut ctx.accounts.campaign;
        c.id = id;
        c.authority = ctx.accounts.authority.key();
        c.mint = ctx.accounts.mint.key();
        c.vault = ctx.accounts.vault.key();
        c.category = category;
        c.urgent = urgent;
        c.goal = goal;
        c.raised = 0;
        c.spent = 0;
        c.donation_count = 0;
        c.invoice_count = 0;
        c.signers = signers;
        c.threshold = threshold;
        c.auditor = auditor;
        c.title = title;
        c.created_at = Clock::get()?.unix_timestamp;
        c.bump = ctx.bumps.campaign;
        c.zakat_raised = 0;
        Ok(())
    }

    /// Donor -> vault. Writes a public Donation receipt (the open ledger).
    /// `kind`: 0 gift, 1 zakat, 2 tithe, 3 tzedakah, 4 dasvandh, 5 dana. Zakat is only accepted by
    /// campaigns whose category serves eligible recipients (disaster relief
    /// for people in need, scholarships for students in need).
    pub fn donate(ctx: Context<Donate>, amount: u64, kind: u8) -> Result<()> {
        require!(amount > 0, WdError::ZeroAmount);
        require!(kind <= KIND_MAX, WdError::BadKind);
        if kind == KIND_ZAKAT {
            require!(zakat_eligible(ctx.accounts.campaign.category), WdError::ZakatNotEligible);
        }
        // v9: a closed campaign, or one past its deadline, takes no new gifts (web, Blink and
        // Solana Pay all build this same instruction, so the rule holds everywhere)
        require!(!trailer_ended(&ctx.accounts.campaign.to_account_info(), Clock::get()?.unix_timestamp), WdError::CampaignClosed);
        let decimals = ctx.accounts.mint.decimals;
        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.donor_token.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.vault.to_account_info(),
                    authority: ctx.accounts.donor.to_account_info(),
                },
            ),
            amount,
            decimals,
        )?;

        let c = &mut ctx.accounts.campaign;
        let d = &mut ctx.accounts.donation;
        d.campaign = c.key();
        d.donor = ctx.accounts.donor.key();
        d.amount = amount;
        d.index = c.donation_count;
        d.created_at = Clock::get()?.unix_timestamp;
        d.bump = ctx.bumps.donation;
        d.kind = kind;

        c.raised = c.raised.checked_add(amount).ok_or(WdError::Overflow)?;
        if kind == KIND_ZAKAT {
            c.zakat_raised = c.zakat_raised.checked_add(amount).ok_or(WdError::Overflow)?;
        }
        c.donation_count += 1;
        Ok(())
    }

    /// Campaign authority posts a supplier invoice. The PDA is keyed by the
    /// invoice file hash, so the same invoice can never be submitted twice.
    pub fn submit_invoice(
        ctx: Context<SubmitInvoice>,
        hash: [u8; 32],
        amount: u64,
        payee: Pubkey,
        description: String,
        uri: String,
    ) -> Result<()> {
        require!(amount > 0, WdError::ZeroAmount);
        require!(description.len() <= 96 && uri.len() <= 128, WdError::TooLong);
        // v6 new rules: only a desk-verified supplier can be paid, and never the charity or a signer.
        if rules_of(&ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)?.is_some() {
            let c = &ctx.accounts.campaign;
            require!(payee != c.authority && !c.signers.contains(&payee), WdError::PayeeNotAllowed);
            require_supplier(&payee, &ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)?;
        }
        let c = &mut ctx.accounts.campaign;
        let inv = &mut ctx.accounts.invoice;
        inv.campaign = c.key();
        inv.index = c.invoice_count;
        inv.hash = hash;
        inv.payee = payee;
        inv.amount = amount;
        inv.description = description;
        inv.uri = uri;
        inv.status = InvoiceStatus::Pending;
        inv.approvals = 0;
        inv.audited = false;
        inv.ai_score = 0;
        inv.ai_held = false;
        inv.vetoed_by = None;
        inv.created_at = Clock::get()?.unix_timestamp;
        inv.bump = ctx.bumps.invoice;
        c.invoice_count += 1;
        Ok(())
    }

    /// AI Auditor verdict. `score` is a 0-100 risk score; `hold` means
    /// "needs every signer, not just the threshold". The Auditor may look again and add a hold, but
    /// v7: a hold that was set once stays, whatever a later audit says.
    pub fn audit(ctx: Context<Audit>, score: u8, hold: bool) -> Result<()> {
        require!(score <= 100, WdError::BadScore);
        let inv = &mut ctx.accounts.invoice;
        // Pending, or paid on the disaster fast path and audited afterwards (a normal payment is
        // always audited first, so a paid and unaudited invoice can only be a fast one).
        require!(
            inv.status == InvoiceStatus::Pending || (inv.status == InvoiceStatus::Paid && !inv.audited),
            WdError::NotPending
        );
        inv.audited = true;
        inv.ai_score = score;
        inv.ai_held |= hold;
        Ok(())
    }

    pub fn approve(ctx: Context<Review>) -> Result<()> {
        let c = &ctx.accounts.campaign;
        let inv = &mut ctx.accounts.invoice;
        require!(inv.status == InvoiceStatus::Pending, WdError::NotPending);
        let idx = signer_index(c, &ctx.accounts.signer.key())?;
        let bit = 1u8 << idx;
        require!(inv.approvals & bit == 0, WdError::AlreadyApproved);
        inv.approvals |= bit;
        Ok(())
    }

    /// v9: approve and keep a record of WHO approved (Approval PDA), so a later signer rotation
    /// cannot hand an old signer's approval to the new one. If the seat was rotated after the
    /// invoice was posted, the new signer approves again here even though the seat's bit is set.
    pub fn approve_signed(ctx: Context<ApproveSigned>) -> Result<()> {
        let c = &ctx.accounts.campaign;
        let inv = &mut ctx.accounts.invoice;
        require!(inv.status == InvoiceStatus::Pending, WdError::NotPending);
        let idx = signer_index(c, &ctx.accounts.signer.key())?;
        let bit = 1u8 << idx;
        if inv.approvals & bit != 0 {
            let log = signer_log(&c.to_account_info(), ctx.remaining_accounts, ctx.program_id)?;
            require!(log.is_some_and(|l| l.rotated_at[idx] >= inv.created_at), WdError::AlreadyApproved);
        }
        inv.approvals |= bit;
        let a = &mut ctx.accounts.approval;
        a.invoice = inv.key();
        a.signer = ctx.accounts.signer.key();
        a.at = Clock::get()?.unix_timestamp;
        a.bump = ctx.bumps.approval;
        Ok(())
    }

    /// A single signer can stop an invoice for good.
    pub fn veto(ctx: Context<Review>) -> Result<()> {
        let c = &ctx.accounts.campaign;
        let inv = &mut ctx.accounts.invoice;
        require!(inv.status == InvoiceStatus::Pending, WdError::NotPending);
        signer_index(c, &ctx.accounts.signer.key())?;
        inv.status = InvoiceStatus::Vetoed;
        inv.vetoed_by = Some(ctx.accounts.signer.key());
        Ok(())
    }

    /// Pays the supplier from the vault once all rules hold. Anyone may crank it.
    pub fn execute(ctx: Context<Execute>) -> Result<()> {
        let c = &ctx.accounts.campaign;
        let inv = &ctx.accounts.invoice;
        require!(inv.status == InvoiceStatus::Pending, WdError::NotPending);
        let now = Clock::get()?.unix_timestamp;
        // Closure and deadline are mirrored in a marker on the campaign account itself, so a client
        // cannot dodge them by leaving the settings account out.
        require!(!trailer_ended(&ctx.accounts.campaign.to_account_info(), now), WdError::CampaignClosed);
        // The settings account (optional, first remaining account) only tunes the auditor timeout,
        // which is capped at the default: leaving it out can only make the rule stricter.
        let (ext_key, _) = Pubkey::find_program_address(&[b"ext", c.key().as_ref()], ctx.program_id);
        let ext = ctx.remaining_accounts.iter().find(|a| a.key == &ext_key).and_then(|a| read_ext(a, ctx.program_id));
        // v5: if the Auditor has not looked at the invoice within the timeout, it can still be paid,
        // but only with EVERY signer (the same bar as a held invoice).
        let timeout = ext.as_ref().map(|e| e.audit_timeout).unwrap_or(DEFAULT_AUDIT_TIMEOUT);
        let timed_out = !inv.audited && now >= inv.created_at.saturating_add(timeout);
        require!(inv.audited || timed_out, WdError::NotAudited);
        let required = if inv.ai_held || timed_out { c.signers.len() as u32 } else { c.threshold as u32 };
        let valid = valid_approvals(&ctx.accounts.campaign.to_account_info(), c, &inv.key(), inv, ctx.remaining_accounts, ctx.program_id)?;
        require!(valid.count_ones() >= required, WdError::NotEnoughApprovals);
        require!(ctx.accounts.vault.amount >= inv.amount, WdError::InsufficientFunds);
        // v6 new rules: the independent signer (desk-verified, not the charity's) must be among the
        // approvals, and the payee must still be a verified supplier.
        if let Some(r) = rules_of(&ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)? {
            require!(r.accepted, WdError::SeatNotAccepted);
            let i = signer_index(c, &r.independent)?;
            require!(valid & (1u8 << i) != 0, WdError::IndependentMustApprove);
            require_supplier(&inv.payee, &ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)?;
        }
        // v8: zakat only pays invoices tagged with an asnaf class.
        zakat_rule(c, &c.key(), &inv.key(), inv.amount, ctx.remaining_accounts, ctx.program_id)?;

        let id_bytes = c.id.to_le_bytes();
        let seeds: &[&[u8]] = &[b"campaign", id_bytes.as_ref(), &[c.bump]];
        let signer_seeds = &[seeds];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.payee_token.to_account_info(),
                    authority: ctx.accounts.campaign.to_account_info(),
                },
                signer_seeds,
            ),
            inv.amount,
            ctx.accounts.mint.decimals,
        )?;

        let amount = inv.amount;
        ctx.accounts.invoice.status = InvoiceStatus::Paid;
        let c = &mut ctx.accounts.campaign;
        c.spent = c.spent.checked_add(amount).ok_or(WdError::Overflow)?;
        Ok(())
    }

    // ------------------------------------------------------------ v5: close, refunds, rotation, fast path

    /// Creates the campaign's settings account (defaults: no deadline, 48 h auditor timeout, no fast path).
    /// Anyone may pay for it; its contents only change through the rules below.
    pub fn init_ext(ctx: Context<InitExt>) -> Result<()> {
        let e = &mut ctx.accounts.ext;
        e.campaign = ctx.accounts.campaign.key();
        e.audit_timeout = DEFAULT_AUDIT_TIMEOUT;
        e.bump = ctx.bumps.ext;
        Ok(())
    }

    /// Campaign authority sets the deadline, the auditor timeout and the disaster fast path caps.
    /// Not after the campaign ended, and the caps can never exceed the program's hard limits.
    pub fn configure(ctx: Context<Configure>, deadline: i64, audit_timeout: i64, fast_cap: u64, fast_daily_cap: u64) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let unit = 10u64.pow(ctx.accounts.mint.decimals as u32);
        let e = &mut ctx.accounts.ext;
        require!(!e.ended(now), WdError::CampaignClosed);
        require!(deadline == 0 || deadline > now, WdError::BadConfig);
        require!(audit_timeout >= MIN_AUDIT_TIMEOUT && audit_timeout <= DEFAULT_AUDIT_TIMEOUT, WdError::BadConfig);
        require!(
            fast_cap <= FAST_MAX_INVOICE * unit && fast_daily_cap <= FAST_MAX_DAILY * unit && fast_cap <= fast_daily_cap,
            WdError::BadConfig
        );
        e.deadline = deadline;
        e.audit_timeout = audit_timeout;
        e.fast_cap = fast_cap;
        e.fast_daily_cap = fast_daily_cap;
        let a = &ctx.accounts;
        mark(&a.campaign.to_account_info(), &a.authority.to_account_info(), &a.system_program, false, deadline)
    }

    /// The campaign authority may close its own campaign at any time: the money can then only go back to donors.
    pub fn close_campaign(ctx: Context<CloseCampaign>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let vault = ctx.accounts.vault.amount;
        let zs = zakat_spent_of(&ctx.accounts.campaign, ctx.remaining_accounts, ctx.program_id)?;
        close_now(&mut ctx.accounts.ext, &ctx.accounts.campaign, vault, now, zs)?;
        let a = &ctx.accounts;
        mark(&a.campaign.to_account_info(), &a.authority.to_account_info(), &a.system_program, true, a.ext.deadline)
    }

    /// A signer proposes a change: kind 0 = replace signer `old` with `new`, kind 1 = close the campaign.
    /// The proposer's approval counts; it applies when `threshold` signers agree.
    pub fn propose<'info>(ctx: Context<'info, Propose<'info>>, kind: u8, old: Pubkey, new: Pubkey) -> Result<()> {
        require!(kind <= PROPOSAL_CLOSE, WdError::BadConfig);
        let now = Clock::get()?.unix_timestamp;
        require!(!ctx.accounts.ext.ended(now), WdError::CampaignClosed);
        let idx = signer_index(&ctx.accounts.campaign, &ctx.accounts.signer.key())?;
        if kind == PROPOSAL_ROTATE {
            signer_index(&ctx.accounts.campaign, &old)?;
            require!(!ctx.accounts.campaign.signers.contains(&new) && new != Pubkey::default(), WdError::BadSigners);
            // v6: the independent seat cannot be voted away (close the campaign instead; donors get refunds).
            if let Some(r) = rules_of(&ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)? {
                require!(old != r.independent, WdError::IndependentSeat);
            }
        }
        let campaign_key = ctx.accounts.campaign.key();
        let p = &mut ctx.accounts.proposal;
        p.campaign = campaign_key;
        p.nonce = ctx.accounts.ext.proposal_count;
        p.kind = kind;
        p.old = old;
        p.new = new;
        p.approvals = 1u8 << idx;
        p.done = false;
        p.created_at = now;
        p.bump = ctx.bumps.proposal;
        ctx.accounts.ext.proposal_count += 1;
        if ctx.accounts.campaign.threshold <= 1 {
            let vault = ctx.accounts.vault.amount;
            let zs = zakat_spent_of(&ctx.accounts.campaign, ctx.remaining_accounts, ctx.program_id)?;
            if ctx.accounts.proposal.kind == PROPOSAL_ROTATE {
                let i = signer_index(&ctx.accounts.campaign, &ctx.accounts.proposal.old)?;
                let ckey = ctx.accounts.campaign.key();
                log_rotation(&ckey, i, now, &ctx.accounts.signer.to_account_info(), &ctx.accounts.system_program, ctx.remaining_accounts, ctx.program_id)?;
                let a = &ctx.accounts;
                let t = trailer(&a.campaign.to_account_info());
                write_trailer(&a.campaign.to_account_info(), &a.signer.to_account_info(), &a.system_program, Trailer { rotated: true, ..t })?;
            }
            apply_proposal(&mut ctx.accounts.proposal, &mut ctx.accounts.campaign, &mut ctx.accounts.ext, vault, now, zs)?;
            if ctx.accounts.proposal.kind == PROPOSAL_CLOSE {
                let a = &ctx.accounts;
                mark(&a.campaign.to_account_info(), &a.signer.to_account_info(), &a.system_program, true, a.ext.deadline)?;
            }
        }
        Ok(())
    }

    pub fn approve_proposal<'info>(ctx: Context<'info, ApproveProposal<'info>>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(!ctx.accounts.proposal.done, WdError::NotPending);
        require!(!ctx.accounts.ext.ended(now), WdError::CampaignClosed);
        let idx = signer_index(&ctx.accounts.campaign, &ctx.accounts.signer.key())?;
        let bit = 1u8 << idx;
        require!(ctx.accounts.proposal.approvals & bit == 0, WdError::AlreadyApproved);
        ctx.accounts.proposal.approvals |= bit;
        if ctx.accounts.proposal.kind == PROPOSAL_ROTATE {
            if let Some(r) = rules_of(&ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)? {
                require!(ctx.accounts.proposal.old != r.independent, WdError::IndependentSeat);
            }
        }
        if ctx.accounts.proposal.approvals.count_ones() >= ctx.accounts.campaign.threshold as u32 {
            let vault = ctx.accounts.vault.amount;
            let zs = zakat_spent_of(&ctx.accounts.campaign, ctx.remaining_accounts, ctx.program_id)?;
            if ctx.accounts.proposal.kind == PROPOSAL_ROTATE {
                // v9: remember when each seat changed hands (see valid_approvals)
                let i = signer_index(&ctx.accounts.campaign, &ctx.accounts.proposal.old)?;
                let ckey = ctx.accounts.campaign.key();
                log_rotation(&ckey, i, now, &ctx.accounts.signer.to_account_info(), &ctx.accounts.system_program, ctx.remaining_accounts, ctx.program_id)?;
                let a = &ctx.accounts;
                let t = trailer(&a.campaign.to_account_info());
                write_trailer(&a.campaign.to_account_info(), &a.signer.to_account_info(), &a.system_program, Trailer { rotated: true, ..t })?;
            }
            apply_proposal(&mut ctx.accounts.proposal, &mut ctx.accounts.campaign, &mut ctx.accounts.ext, vault, now, zs)?;
            if ctx.accounts.proposal.kind == PROPOSAL_CLOSE {
                let a = &ctx.accounts;
                mark(&a.campaign.to_account_info(), &a.signer.to_account_info(), &a.system_program, true, a.ext.deadline)?;
            }
        }
        Ok(())
    }

    /// After the campaign ended, anyone may mark a still-pending invoice as void (it can never be paid).
    pub fn void_invoice(ctx: Context<VoidInvoice>) -> Result<()> {
        require!(ctx.accounts.ext.ended(Clock::get()?.unix_timestamp), WdError::NotClosed);
        let inv = &mut ctx.accounts.invoice;
        require!(inv.status == InvoiceStatus::Pending, WdError::NotPending);
        inv.status = InvoiceStatus::Voided;
        Ok(())
    }

    /// After close (or the deadline), a donor takes back their share of what is left in the vault:
    /// amount x vault-at-close / raised-at-close. Gifts made after the close come back in full.
    /// One claim per Donation receipt (the Refund PDA can only be created once).
    pub fn claim_refund(ctx: Context<ClaimRefund>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let vault_now = ctx.accounts.vault.amount;
        require!(ctx.accounts.ext.ended(now), WdError::NotClosed);
        if !ctx.accounts.ext.snapshot {
            let zs = zakat_spent_of(&ctx.accounts.campaign, ctx.remaining_accounts, ctx.program_id)?;
            take_snapshot(&mut ctx.accounts.ext, &ctx.accounts.campaign, vault_now, now, zs);
        }
        let e = &ctx.accounts.ext;
        let d = &ctx.accounts.donation;
        // v9: unused zakat is not refunded by a formula: what happens to it (return, or another
        // eligible use) is for the charity and qualified people to decide, so it stays in the vault
        require!(!(d.kind == KIND_ZAKAT && ctx.accounts.campaign.zakat_raised > 0), WdError::ZakatHeldForReview);
        let share = if d.index >= e.refund_cutoff || e.refund_base == 0 {
            d.amount
        } else {
            ((d.amount as u128) * (e.refund_pool as u128) / (e.refund_base as u128)) as u64
        };
        let amount = share.min(vault_now);
        require!(amount > 0, WdError::ZeroAmount);
        let donation_key = d.key();
        let donor_key = d.donor;

        let c = &ctx.accounts.campaign;
        let id_bytes = c.id.to_le_bytes();
        let seeds: &[&[u8]] = &[b"campaign", id_bytes.as_ref(), &[c.bump]];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.donor_token.to_account_info(),
                    authority: ctx.accounts.campaign.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        let r = &mut ctx.accounts.refund;
        r.donation = donation_key;
        r.donor = donor_key;
        r.amount = amount;
        r.at = now;
        r.bump = ctx.bumps.refund;
        ctx.accounts.ext.refunded = ctx.accounts.ext.refunded.checked_add(amount).ok_or(WdError::Overflow)?;
        Ok(())
    }

    /// Disaster fast path: ONE signer pays a small invoice before the audit, within the campaign's
    /// per-invoice and per-day caps. The Auditor still reviews it afterwards ("paid fast, audited later").
    pub fn fast_pay(ctx: Context<FastPay>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let amount = ctx.accounts.invoice.amount;
        signer_index(&ctx.accounts.campaign, &ctx.accounts.signer.key())?;
        require!(ctx.accounts.invoice.status == InvoiceStatus::Pending, WdError::NotPending);
        // v9: an invoice the Auditor held needs every signer; the one-signer fast path is closed to it
        require!(!ctx.accounts.invoice.ai_held, WdError::HeldNotFast);
        require!(ctx.accounts.vault.amount >= amount, WdError::InsufficientFunds);
        // v6 new rules: only the independent signer may use the fast path, and only to a verified supplier.
        if let Some(r) = rules_of(&ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)? {
            require!(r.accepted && r.independent == ctx.accounts.signer.key(), WdError::IndependentMustApprove);
            require_supplier(&ctx.accounts.invoice.payee, &ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id)?;
        }
        {
            let e = &mut ctx.accounts.ext;
            require!(!e.ended(now), WdError::CampaignClosed);
            require!(e.fast_cap > 0 && amount <= e.fast_cap, WdError::OverFastCap);
            let day = now / 86_400;
            if e.fast_day != day {
                e.fast_day = day;
                e.fast_spent_today = 0;
            }
            let after = e.fast_spent_today.checked_add(amount).ok_or(WdError::Overflow)?;
            require!(after <= e.fast_daily_cap, WdError::OverFastCap);
            e.fast_spent_today = after;
        }
        let c = &ctx.accounts.campaign;
        zakat_rule(c, &c.key(), &ctx.accounts.invoice.key(), amount, ctx.remaining_accounts, ctx.program_id)?;
        let id_bytes = c.id.to_le_bytes();
        let seeds: &[&[u8]] = &[b"campaign", id_bytes.as_ref(), &[c.bump]];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                TransferChecked {
                    from: ctx.accounts.vault.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.payee_token.to_account_info(),
                    authority: ctx.accounts.campaign.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;
        ctx.accounts.invoice.status = InvoiceStatus::Paid;
        let invoice_key = ctx.accounts.invoice.key();
        let signer_key = ctx.accounts.signer.key();
        let f = &mut ctx.accounts.fast;
        f.invoice = invoice_key;
        f.signer = signer_key;
        f.amount = amount;
        f.at = now;
        f.bump = ctx.bumps.fast;
        let c = &mut ctx.accounts.campaign;
        c.spent = c.spent.checked_add(amount).ok_or(WdError::Overflow)?;
        Ok(())
    }

    // ------------------------------------------------------------ v6: verified registries and new rules

    /// One-time setup by the program's upgrade authority: who runs the verification desk, and the
    /// separate sandbox registrar whose entries are always labelled as test entries.
    pub fn init_config(ctx: Context<InitConfig>, admin: Pubkey, sandbox_admin: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = admin;
        c.sandbox_admin = sandbox_admin;
        c.bump = ctx.bumps.config;
        Ok(())
    }

    /// The desk hands its role to another key (for example a Squads multisig vault).
    pub fn set_desk(ctx: Context<SetDesk>, admin: Pubkey, sandbox_admin: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = admin;
        c.sandbox_admin = sandbox_admin;
        Ok(())
    }

    /// Step 1 of registration: the person applies with their own wallet (so the desk never handles
    /// anyone's key). The entry stays inactive until the desk verifies it. Applying again after a
    /// revocation keeps `registrar` and `sandbox`, so the entry's history cannot be wiped (v7).
    pub fn apply_independent(ctx: Context<ApplyIndependent>, name: String, title: String, firm: String, licence: String) -> Result<()> {
        require!(name.len() <= 48 && title.len() <= 48 && firm.len() <= 64 && licence.len() <= 32, WdError::TooLong);
        require!(!name.is_empty() && !licence.is_empty(), WdError::BadConfig);
        let r = &mut ctx.accounts.independent;
        require!(!r.active, WdError::AlreadyVerified);
        r.wallet = ctx.accounts.wallet.key();
        r.name = name;
        r.title = title;
        r.firm = firm;
        r.licence = licence;
        r.verified_at = 0;
        r.bump = ctx.bumps.independent;
        Ok(())
    }

    /// A supplier applies: legal name, a checksum-valid tax number (VKN) and city.
    pub fn apply_supplier(ctx: Context<ApplySupplier>, legal_name: String, vkn: [u8; 10], city: String) -> Result<()> {
        require!(legal_name.len() <= 64 && city.len() <= 32 && !legal_name.is_empty(), WdError::TooLong);
        require!(vkn_valid(&vkn), WdError::BadVkn);
        let s = &mut ctx.accounts.supplier;
        require!(!s.active, WdError::AlreadyVerified);
        s.wallet = ctx.accounts.wallet.key();
        s.legal_name = legal_name;
        s.vkn = vkn;
        s.city = city;
        s.verified_at = 0;
        s.bump = ctx.bumps.supplier;
        Ok(())
    }

    /// A delivery witness applies (a headman, a school principal: title and institution only, no
    /// personal ID on chain).
    pub fn apply_witness(ctx: Context<ApplyWitness>, title: String, institution: String, city: String) -> Result<()> {
        require!(title.len() <= 48 && institution.len() <= 64 && city.len() <= 32 && !institution.is_empty(), WdError::TooLong);
        let w = &mut ctx.accounts.witness;
        require!(!w.active, WdError::AlreadyVerified);
        w.wallet = ctx.accounts.wallet.key();
        w.title = title;
        w.institution = institution;
        w.city = city;
        w.verified_at = 0;
        w.bump = ctx.bumps.witness;
        Ok(())
    }

    /// Step 2: the desk verifies (active = true) or revokes (false) an entry: kind 0 independent,
    /// 1 supplier, 2 witness. The sandbox registrar's entries are labelled as test entries, and it can
    /// never touch an entry the real desk verified, refused or revoked (v7: a "no" from the real desk
    /// also leaves its key on the entry, so the sandbox registrar cannot bring it back).
    pub fn verify_entry(ctx: Context<VerifyEntry>, kind: u8, active: bool) -> Result<()> {
        let desk = ctx.accounts.desk.key();
        let sandbox = registrar(&ctx.accounts.config, &desk)?;
        let now = Clock::get()?.unix_timestamp;
        let acc = &ctx.accounts.entry;
        require!(acc.owner == ctx.program_id, WdError::BadConfig);
        let mut data = acc.try_borrow_mut_data()?;
        macro_rules! set {
            ($t:ty) => {{
                let mut e = <$t>::try_deserialize(&mut &data[..])?;
                require!(!sandbox || e.registrar == Pubkey::default() || (e.sandbox && e.registrar == desk), WdError::NotDesk);
                e.active = active;
                if active {
                    e.verified_at = now;
                    e.sandbox = sandbox;
                }
                if active || !sandbox {
                    e.registrar = desk;
                }
                let mut w: &mut [u8] = &mut data[..];
                e.try_serialize(&mut w)?;
            }};
        }
        match kind {
            0 => set!(Independent),
            1 => set!(Supplier),
            2 => set!(Witness),
            _ => return err!(WdError::BadConfig),
        }
        Ok(())
    }

    /// The charity puts a fresh campaign (no gifts, no invoices yet) under the new rules: a
    /// desk-verified independent signer must be one of its signers, approve every payout, and only
    /// verified suppliers can be paid. This cannot be undone. v7: the campaign also remembers whether
    /// that independent signer came from the real desk or from the sandbox registrar.
    pub fn adopt_rules(ctx: Context<AdoptRules>) -> Result<()> {
        let c = &ctx.accounts.campaign;
        let ind = &ctx.accounts.independent;
        require!(c.donation_count == 0 && c.invoice_count == 0, WdError::RulesTooLate);
        require!(ind.active, WdError::IndependentNotVerified);
        require!(c.signers.contains(&ind.wallet) && ind.wallet != c.authority, WdError::IndependentNotVerified);
        // A single independent signer must not be able to pay on its own either.
        require!(c.threshold >= 2, WdError::BadSigners);
        let r = &mut ctx.accounts.rules;
        r.campaign = c.key();
        r.independent = ind.wallet;
        r.accepted = false;
        r.adopted_at = Clock::get()?.unix_timestamp;
        r.bump = ctx.bumps.rules;
        let a = &ctx.accounts;
        let t = trailer(&a.campaign.to_account_info());
        write_trailer(&a.campaign.to_account_info(), &a.authority.to_account_info(), &a.system_program, Trailer { rules: true, kind: if ind.sandbox { KIND_TEST } else { KIND_REAL }, ..t })
    }

    /// The independent signer accepts the seat with its own wallet; nothing can be paid before.
    pub fn accept_seat(ctx: Context<AcceptSeat>) -> Result<()> {
        let r = &mut ctx.accounts.rules;
        require!(r.independent == ctx.accounts.independent.key(), WdError::IndependentNotVerified);
        r.accepted = true;
        Ok(())
    }

    /// A desk-verified witness confirms that the goods of a paid invoice arrived, with the hash of a
    /// photo (the file itself stays off chain). One confirmation per witness and invoice.
    /// v7: a sandbox witness only counts in a test campaign, so it must pass the campaign (and, for
    /// campaigns adopted before v7, the Rules and Independent accounts) as remaining accounts.
    pub fn confirm_delivery(ctx: Context<ConfirmDelivery>, photo: [u8; 32], count: u32, condition: u8) -> Result<()> {
        require!(ctx.accounts.witness_reg.active, WdError::WitnessNotVerified);
        if ctx.accounts.witness_reg.sandbox {
            let c = ctx.remaining_accounts.iter().find(|a| *a.key == ctx.accounts.invoice.campaign && a.owner == ctx.program_id);
            require!(c.is_some_and(|c| test_campaign(c, ctx.remaining_accounts, ctx.program_id)), WdError::SandboxEntry);
        }
        require!(ctx.accounts.invoice.status == InvoiceStatus::Paid, WdError::NotPending);
        require!(condition <= 2 && count > 0, WdError::BadConfig);
        let d = &mut ctx.accounts.delivery;
        d.invoice = ctx.accounts.invoice.key();
        d.witness = ctx.accounts.witness.key();
        d.photo = photo;
        d.count = count;
        d.condition = condition;
        d.at = Clock::get()?.unix_timestamp;
        d.bump = ctx.bumps.delivery;
        Ok(())
    }

    /// Mints a soulbound badge for a cause category. Proof = one of the
    /// donor's own Donation receipts to a campaign of that category.
    /// A Badge is a PDA owned by this program: it has no transfer instruction,
    /// so it can never be sold or moved to another wallet.
    pub fn claim_badge(ctx: Context<ClaimBadge>, category: u8) -> Result<()> {
        require!(ctx.accounts.campaign.category == category, WdError::BadCategory);
        let b = &mut ctx.accounts.badge;
        b.owner = ctx.accounts.donor.key();
        b.category = category;
        b.first_donation = ctx.accounts.donation.key();
        b.claimed_at = Clock::get()?.unix_timestamp;
        b.bump = ctx.bumps.badge;
        Ok(())
    }

    // ------------------------------------------------------------ v8: zakat sub-vault and recipient receipts

    /// Creates the campaign's zakat ledger, which records how much of its zakat has been spent.
    /// Anyone may pay for it. Needed before an asnaf-tagged invoice of a campaign holding zakat is paid.
    pub fn init_zakat_ledger(ctx: Context<InitZakatLedger>) -> Result<()> {
        require!(zakat_eligible(ctx.accounts.campaign.category), WdError::ZakatNotEligible);
        let l = &mut ctx.accounts.ledger;
        l.campaign = ctx.accounts.campaign.key();
        l.zakat_spent = 0;
        l.bump = ctx.bumps.ledger;
        Ok(())
    }

    /// The charity tags a pending invoice with the class of zakat recipients (asnaf, 1-8) it serves.
    /// Only a tagged invoice may be paid with zakat; an untagged one is paid from the other gifts only.
    pub fn tag_asnaf(ctx: Context<TagAsnaf>, asnaf: u8) -> Result<()> {
        require!(zakat_eligible(ctx.accounts.campaign.category), WdError::ZakatNotEligible);
        require!((ASNAF_MIN..=ASNAF_MAX).contains(&asnaf), WdError::BadAsnaf);
        require!(ctx.accounts.invoice.status == InvoiceStatus::Pending, WdError::NotPending);
        // v9.1: the signers must know it is zakat when they approve: no tag once any approval exists
        require!(ctx.accounts.invoice.approvals == 0, WdError::TagAfterApproval);
        let t = &mut ctx.accounts.tag;
        t.invoice = ctx.accounts.invoice.key();
        t.asnaf = asnaf;
        t.bump = ctx.bumps.tag;
        Ok(())
    }

    /// The recipient confirms "I received it" with their own wallet. Only sha256(wallet) and the
    /// asnaf class are stored. One receipt per recipient and invoice.
    pub fn confirm_receipt(ctx: Context<ConfirmReceipt>, proof: [u8; 32], asnaf: u8) -> Result<()> {
        require!(proof == sha256(ctx.accounts.recipient.key().as_ref()), WdError::BadProof);
        check_receipt(&ctx.accounts.campaign, &ctx.accounts.invoice, asnaf)?;
        tag_matches(&ctx.accounts.campaign, &ctx.accounts.invoice.key(), asnaf, ctx.remaining_accounts, ctx.program_id)?;
        let r = &mut ctx.accounts.receipt;
        r.invoice = ctx.accounts.invoice.key();
        r.proof = proof;
        r.asnaf = asnaf;
        r.by_code = false;
        r.confirmed = true;
        r.issuer = ctx.accounts.recipient.key();
        r.at = Clock::get()?.unix_timestamp;
        r.bump = ctx.bumps.receipt;
        Ok(())
    }

    /// A recipient without a wallet: a desk-verified witness issues a one-time code and stores only
    /// sha256(code). The recipient later redeems the code (anyone may send it for them).
    pub fn issue_receipt_code(ctx: Context<IssueReceiptCode>, proof: [u8; 32], asnaf: u8) -> Result<()> {
        require!(ctx.accounts.witness_reg.active, WdError::WitnessNotVerified);
        if ctx.accounts.witness_reg.sandbox {
            require!(test_campaign(&ctx.accounts.campaign.to_account_info(), ctx.remaining_accounts, ctx.program_id), WdError::SandboxEntry);
        }
        check_receipt(&ctx.accounts.campaign, &ctx.accounts.invoice, asnaf)?;
        tag_matches(&ctx.accounts.campaign, &ctx.accounts.invoice.key(), asnaf, ctx.remaining_accounts, ctx.program_id)?;
        let r = &mut ctx.accounts.receipt;
        r.invoice = ctx.accounts.invoice.key();
        r.proof = proof;
        r.asnaf = asnaf;
        r.by_code = true;
        r.confirmed = false;
        r.issuer = ctx.accounts.witness.key();
        r.at = Clock::get()?.unix_timestamp;
        r.bump = ctx.bumps.receipt;
        Ok(())
    }

    /// The recipient's code, shown once: its sha256 must match the receipt. Then it counts as received.
    pub fn redeem_receipt_code(ctx: Context<RedeemReceiptCode>, code: Vec<u8>) -> Result<()> {
        let r = &mut ctx.accounts.receipt;
        require!(r.by_code && !r.confirmed, WdError::BadProof);
        require!(code.len() >= 6 && code.len() <= 64 && sha256(&code) == r.proof, WdError::BadProof);
        r.confirmed = true;
        r.at = Clock::get()?.unix_timestamp;
        Ok(())
    }
}

pub const KIND_ZAKAT: u8 = 1;
/// Faith-based gift kinds: 2 tithe (Christian), 3 tzedakah (Jewish), 4 dasvandh (Sikh), 5 dana (Hindu / Buddhist).
pub const KIND_MAX: u8 = 5;

/// Categories that may receive zakat: 0 disaster relief, 5 scholarships.
pub fn zakat_eligible(category: u8) -> bool {
    category == 0 || category == 5
}

/// The eight classes of zakat recipients (asnaf), numbered 1-8: fuqara, masakin, amilin, muallafa,
/// riqab, gharimin, fi sabilillah, ibn as-sabil. 0 means none.
pub const ASNAF_MIN: u8 = 1;
pub const ASNAF_MAX: u8 = 8;

pub fn sha256(data: &[u8]) -> [u8; 32] {
    solana_sha256_hasher::hash(data).to_bytes()
}

/// v8 zakat sub-vault. A campaign's zakat may only pay invoices tagged with an asnaf class.
/// An untagged invoice is paid from the other gifts only: (raised - zakat_raised) - (spent - zakat_spent).
/// A tagged invoice spends zakat first and records it in the zakat ledger, which must then ride along
/// as a writable remaining account. Leaving the ledger out of an untagged payment counts every past
/// payout as non-zakat money, which can only make the rule stricter.
fn zakat_rule(c: &Campaign, campaign: &Pubkey, invoice: &Pubkey, amount: u64, rem: &[AccountInfo], program_id: &Pubkey) -> Result<()> {
    if c.zakat_raised == 0 {
        return Ok(());
    }
    let (lkey, _) = Pubkey::find_program_address(&[b"zakat", campaign.as_ref()], program_id);
    let (tkey, _) = Pubkey::find_program_address(&[b"asnaf", invoice.as_ref()], program_id);
    let tagged = find_account::<AsnafTag>(rem, &tkey, program_id).is_some_and(|t| t.invoice == *invoice && (ASNAF_MIN..=ASNAF_MAX).contains(&t.asnaf));
    let ledger_acc = rem.iter().find(|a| a.key == &lkey && a.owner == program_id);
    let ledger: Option<ZakatLedger> = find_account(rem, &lkey, program_id);
    let zakat_spent = ledger.as_ref().map(|l| l.zakat_spent).unwrap_or(0);
    let zakat_left = c.zakat_raised.saturating_sub(zakat_spent);
    let other_left = c.raised.saturating_sub(c.zakat_raised).saturating_sub(c.spent.saturating_sub(zakat_spent));
    if !tagged {
        require!(other_left >= amount, WdError::ZakatNeedsAsnaf);
        return Ok(());
    }
    let (acc, mut l) = match (ledger_acc, ledger) {
        (Some(a), Some(l)) if a.is_writable && l.campaign == *campaign => (a, l),
        _ => return err!(WdError::ZakatLedgerMissing),
    };
    let from_zakat = amount.min(zakat_left);
    require!(amount - from_zakat <= other_left, WdError::InsufficientFunds);
    l.zakat_spent = l.zakat_spent.checked_add(from_zakat).ok_or(WdError::Overflow)?;
    let mut data = acc.try_borrow_mut_data()?;
    l.try_serialize(&mut &mut data[..])?;
    Ok(())
}

/// v9: zakat already paid out. A campaign that holds zakat must name its ledger account (it may not
/// exist yet: then nothing was paid from zakat), so a client cannot leave it out to move the line.
fn zakat_spent_of(c: &Account<Campaign>, rem: &[AccountInfo], program_id: &Pubkey) -> Result<u64> {
    if c.zakat_raised == 0 {
        return Ok(0);
    }
    let (lkey, _) = Pubkey::find_program_address(&[b"zakat", c.key().as_ref()], program_id);
    let acc = rem.iter().find(|a| a.key == &lkey).ok_or(error!(WdError::ZakatLedgerMissing))?;
    if acc.data_is_empty() {
        return Ok(0);
    }
    let l: ZakatLedger = find_account(rem, &lkey, program_id).ok_or(error!(WdError::ZakatLedgerMissing))?;
    Ok(l.zakat_spent)
}

/// v9: on an asnaf-tagged invoice the recipient's class must be the tagged one. The tag account
/// must ride along on zakat campaigns (empty = the invoice was not tagged).
fn tag_matches(c: &Campaign, invoice: &Pubkey, asnaf: u8, rem: &[AccountInfo], program_id: &Pubkey) -> Result<()> {
    if !zakat_eligible(c.category) {
        return Ok(());
    }
    let (tkey, _) = Pubkey::find_program_address(&[b"asnaf", invoice.as_ref()], program_id);
    let acc = rem.iter().find(|a| a.key == &tkey).ok_or(error!(WdError::AsnafMismatch))?;
    if acc.data_is_empty() {
        return Ok(());
    }
    let t: AsnafTag = find_account(rem, &tkey, program_id).ok_or(error!(WdError::AsnafMismatch))?;
    require!(t.asnaf == asnaf, WdError::AsnafMismatch);
    Ok(())
}

/// v9: the signer log ["signers", campaign]; it must ride along (empty = no seat was ever rotated).
fn signer_log(info: &AccountInfo, rem: &[AccountInfo], program_id: &Pubkey) -> Result<Option<SignerLog>> {
    if !trailer(info).rotated {
        return Ok(None);
    }
    let (k, _) = Pubkey::find_program_address(&[b"signers", info.key.as_ref()], program_id);
    let acc = rem.iter().find(|a| a.key == &k).ok_or(error!(WdError::SignerLogMissing))?;
    if acc.data_is_empty() {
        return Ok(None);
    }
    Ok(Some(find_account(rem, &k, program_id).ok_or(error!(WdError::SignerLogMissing))?))
}

/// v9: approvals that belong to the CURRENT signer of each seat. A seat counts if its signer has an
/// Approval record for this invoice, or (older approvals, a bit only) if the seat was not handed
/// to someone else after the invoice was posted.
fn valid_approvals(info: &AccountInfo, c: &Campaign, invoice: &Pubkey, inv: &Invoice, rem: &[AccountInfo], program_id: &Pubkey) -> Result<u8> {
    let log = signer_log(info, rem, program_id)?;
    let mut ok = 0u8;
    for (i, s) in c.signers.iter().enumerate() {
        let (ak, _) = Pubkey::find_program_address(&[b"approval", invoice.as_ref(), s.as_ref()], program_id);
        let signed = find_account::<Approval>(rem, &ak, program_id).is_some_and(|a| a.invoice == *invoice && a.signer == *s);
        let bit = inv.approvals & (1u8 << i) != 0;
        let rotated_after = log.as_ref().is_some_and(|l| l.rotated_at[i] >= inv.created_at);
        if signed || (bit && !rotated_after) {
            ok |= 1u8 << i;
        }
    }
    Ok(ok)
}

/// v9: write when seat `i` changed hands; creates the log on first use (paid by the signer).
fn log_rotation<'a>(campaign: &Pubkey, i: usize, now: i64, payer: &AccountInfo<'a>, system: &Program<'a, System>, rem: &[AccountInfo<'a>], program_id: &Pubkey) -> Result<()> {
    let (k, bump) = Pubkey::find_program_address(&[b"signers", campaign.as_ref()], program_id);
    let acc = rem.iter().find(|a| a.key == &k).ok_or(error!(WdError::SignerLogMissing))?;
    require!(acc.is_writable, WdError::SignerLogMissing);
    let mut log = if acc.data_is_empty() {
        let space = 8 + SignerLog::INIT_SPACE;
        let seeds: &[&[u8]] = &[b"signers", campaign.as_ref(), &[bump]];
        anchor_lang::system_program::create_account(
            CpiContext::new_with_signer(system.key(), anchor_lang::system_program::CreateAccount { from: payer.clone(), to: acc.clone() }, &[seeds]),
            Rent::get()?.minimum_balance(space),
            space as u64,
            program_id,
        )?;
        SignerLog { campaign: *campaign, rotated_at: [0; MAX_SIGNERS], bump }
    } else {
        find_account::<SignerLog>(rem, &k, program_id).ok_or(error!(WdError::SignerLogMissing))?
    };
    log.rotated_at[i] = now;
    let mut data = acc.try_borrow_mut_data()?;
    log.try_serialize(&mut &mut data[..])?;
    Ok(())
}

/// A receipt is for a paid invoice of a campaign. Zakat campaigns name an asnaf class (1-8); others use 0.
fn check_receipt(c: &Campaign, inv: &Invoice, asnaf: u8) -> Result<()> {
    require!(inv.status == InvoiceStatus::Paid, WdError::NotPending);
    if zakat_eligible(c.category) {
        require!((ASNAF_MIN..=ASNAF_MAX).contains(&asnaf), WdError::BadAsnaf);
    } else {
        require!(asnaf == 0, WdError::BadAsnaf);
    }
    Ok(())
}

fn signer_index(c: &Campaign, key: &Pubkey) -> Result<usize> {
    c.signers.iter().position(|s| s == key).ok_or(error!(WdError::NotASigner))
}

/// 48 hours unless the campaign sets its own (at least one minute, for demos).
pub const DEFAULT_AUDIT_TIMEOUT: i64 = 48 * 3600;
pub const MIN_AUDIT_TIMEOUT: i64 = 60;
/// Hard limits of the disaster fast path, in whole tokens (dollars).
pub const FAST_MAX_INVOICE: u64 = 500;
pub const FAST_MAX_DAILY: u64 = 2000;
pub const PROPOSAL_ROTATE: u8 = 0;
pub const PROPOSAL_CLOSE: u8 = 1;

/// Marker appended to a Campaign account, so rules cannot be dodged by leaving a settings account out.
/// v5: "WD" 5, closed (1 byte), deadline (i64 LE) = 12 bytes.
/// v6: "WD" 6, closed, deadline, new-rules flag (1 byte), campaign kind (1 byte, v7), 2 spare = 16 bytes. It starts at the same
/// offset as a v5 marker, so a v5 marker becomes a v6 one by growing the account by 4 bytes.
const MARK5: &[u8; 3] = b"WD\x05";
const MARK5_LEN: usize = 12;
const MARK6: &[u8; 3] = b"WD\x06";
const MARK6_LEN: usize = 16;
/// Campaign kind in the marker (v7). 0 = rules adopted before v7: look at the independent's own entry.
const KIND_REAL: u8 = 1;
const KIND_TEST: u8 = 2;

#[derive(Clone, Copy, Default)]
struct Trailer {
    closed: bool,
    deadline: i64,
    rules: bool,
    kind: u8,
    /// v9: a signer seat was handed to someone else at least once (the signer log then must ride along)
    rotated: bool,
}

/// (offset, length) of the marker, if any.
fn mark_at(data: &[u8]) -> Option<(usize, usize)> {
    let len = data.len();
    let base = 8 + Campaign::INIT_SPACE;
    if len >= base + MARK6_LEN && &data[len - MARK6_LEN..len - MARK6_LEN + 3] == MARK6 {
        return Some((len - MARK6_LEN, MARK6_LEN));
    }
    (len >= base + MARK5_LEN && &data[len - MARK5_LEN..len - MARK5_LEN + 3] == MARK5).then(|| (len - MARK5_LEN, MARK5_LEN))
}

fn trailer(info: &AccountInfo) -> Trailer {
    let Ok(data) = info.try_borrow_data() else { return Trailer::default() };
    let Some((at, len)) = mark_at(&data) else { return Trailer::default() };
    Trailer {
        closed: data[at + 3] == 1,
        deadline: i64::from_le_bytes(data[at + 4..at + 12].try_into().unwrap()),
        rules: len == MARK6_LEN && data[at + 12] == 1,
        kind: if len == MARK6_LEN { data[at + 13] } else { 0 },
        rotated: len == MARK6_LEN && data[at + 14] == 1,
    }
}

/// True if the campaign's marker says it is closed or past its deadline.
fn trailer_ended(info: &AccountInfo, now: i64) -> bool {
    let t = trailer(info);
    t.closed || (t.deadline != 0 && now >= t.deadline)
}

/// Writes the marker in the v6 layout (adding or growing it, rent paid by `payer`).
fn write_trailer<'a>(info: &AccountInfo<'a>, payer: &AccountInfo<'a>, system: &Program<'a, System>, t: Trailer) -> Result<()> {
    let extra = match mark_at(&info.try_borrow_data()?) {
        Some((_, MARK6_LEN)) => 0,
        Some(_) => MARK6_LEN - MARK5_LEN,
        None => MARK6_LEN,
    };
    if extra > 0 {
        let new_len = info.data_len() + extra;
        let need = Rent::get()?.minimum_balance(new_len).saturating_sub(info.lamports());
        if need > 0 {
            anchor_lang::system_program::transfer(
                CpiContext::new(system.key(), anchor_lang::system_program::Transfer { from: payer.clone(), to: info.clone() }),
                need,
            )?;
        }
        info.resize(new_len)?;
    }
    let mut data = info.try_borrow_mut_data()?;
    let at = data.len() - MARK6_LEN;
    data[at..at + 3].copy_from_slice(MARK6);
    data[at + 3] = t.closed as u8;
    data[at + 4..at + 12].copy_from_slice(&t.deadline.to_le_bytes());
    data[at + 12] = t.rules as u8;
    data[at + 13] = t.kind;
    data[at + 14] = t.rotated as u8;
    data[at + 15] = 0;
    Ok(())
}

/// Closure / deadline marker (keeps the new-rules flag and the campaign kind).
fn mark<'a>(info: &AccountInfo<'a>, payer: &AccountInfo<'a>, system: &Program<'a, System>, closed: bool, deadline: i64) -> Result<()> {
    let t = trailer(info);
    write_trailer(info, payer, system, Trailer { closed, deadline, ..t })
}

/// Reads a program account of type T at `key` from the remaining accounts.
fn find_account<T: AccountDeserialize + Discriminator>(rem: &[AccountInfo], key: &Pubkey, program_id: &Pubkey) -> Option<T> {
    let acc = rem.iter().find(|a| a.key == key)?;
    if acc.owner != program_id || acc.data_is_empty() {
        return None;
    }
    let data = acc.try_borrow_data().ok()?;
    T::try_deserialize(&mut &data[..]).ok()
}

/// New-rules campaigns: the Rules account must ride along, accepted by its independent signer.
fn rules_of(campaign: &AccountInfo, rem: &[AccountInfo], program_id: &Pubkey) -> Result<Option<Rules>> {
    if !trailer(campaign).rules {
        return Ok(None);
    }
    let (key, _) = Pubkey::find_program_address(&[b"rules", campaign.key.as_ref()], program_id);
    let r: Rules = find_account(rem, &key, program_id).ok_or(error!(WdError::RulesMissing))?;
    Ok(Some(r))
}

/// v7: is this a test campaign, i.e. was its independent signer registered by the sandbox registrar?
/// Campaigns that adopted the rules before v7 have no kind in their marker: then the Rules and
/// Independent accounts must ride along to prove it. Anything unproven counts as a real campaign.
fn test_campaign(campaign: &AccountInfo, rem: &[AccountInfo], program_id: &Pubkey) -> bool {
    let t = trailer(campaign);
    if !t.rules || t.kind != 0 {
        return t.rules && t.kind == KIND_TEST;
    }
    let Ok(Some(r)) = rules_of(campaign, rem, program_id) else { return false };
    let (key, _) = Pubkey::find_program_address(&[b"independent", r.independent.as_ref()], program_id);
    find_account::<Independent>(rem, &key, program_id).is_some_and(|i| i.sandbox)
}

/// New-rules campaigns only pay a supplier the verification desk registered (and has not revoked).
/// v7: a supplier registered by the sandbox registrar is only good for test campaigns.
fn require_supplier(payee: &Pubkey, campaign: &AccountInfo, rem: &[AccountInfo], program_id: &Pubkey) -> Result<()> {
    let (key, _) = Pubkey::find_program_address(&[b"supplier", payee.as_ref()], program_id);
    let s: Supplier = find_account(rem, &key, program_id).ok_or(error!(WdError::SupplierNotVerified))?;
    require!(s.active && s.wallet == *payee, WdError::SupplierNotVerified);
    require!(!s.sandbox || test_campaign(campaign, rem, program_id), WdError::SandboxEntry);
    Ok(())
}

/// Turkish tax number (VKN): 10 digits, the last one a checksum.
pub fn vkn_valid(v: &[u8; 10]) -> bool {
    if !v.iter().all(|c| c.is_ascii_digit()) {
        return false;
    }
    let d: Vec<u32> = v.iter().map(|c| (c - b'0') as u32).collect();
    let mut sum = 0u32;
    for i in 0..9 {
        let t = (d[i] + 9 - i as u32) % 10;
        let mut x = (t * (1u32 << (9 - i))) % 9;
        if t != 0 && x == 0 {
            x = 9;
        }
        sum += x;
    }
    (10 - sum % 10) % 10 == d[9]
}

fn registrar(cfg: &Config, key: &Pubkey) -> Result<bool> {
    // Returns true for the sandbox registrar (entries it makes are labelled as test entries).
    if *key == cfg.admin {
        Ok(false)
    } else if *key == cfg.sandbox_admin && cfg.sandbox_admin != Pubkey::default() {
        Ok(true)
    } else {
        err!(WdError::NotDesk)
    }
}

/// The settings account is optional for older campaigns: read it only if it exists.
fn read_ext(acc: &AccountInfo, program_id: &Pubkey) -> Option<CampaignExt> {
    if acc.owner != program_id || acc.data_is_empty() {
        return None;
    }
    let data = acc.try_borrow_data().ok()?;
    CampaignExt::try_deserialize(&mut &data[..]).ok()
}

/// v9: with zakat in the campaign, the refund formula covers the GENERAL gifts only: their pool is
/// what is left of them, (raised - zakat_raised) - (spent - zakat_spent), and their base is the
/// general gifts raised. The unused zakat stays in the vault, held for review.
fn take_snapshot(e: &mut CampaignExt, c: &Campaign, vault: u64, now: i64, zakat_spent: u64) {
    e.snapshot = true;
    if c.zakat_raised > 0 {
        let general_left = c.raised.saturating_sub(c.zakat_raised).saturating_sub(c.spent.saturating_sub(zakat_spent));
        e.refund_pool = general_left.min(vault);
        e.refund_base = c.raised.saturating_sub(c.zakat_raised);
    } else {
        e.refund_pool = vault;
        e.refund_base = c.raised;
    }
    e.refund_cutoff = c.donation_count;
    if e.closed_at == 0 {
        e.closed_at = now;
    }
}

fn close_now(e: &mut CampaignExt, c: &Campaign, vault: u64, now: i64, zakat_spent: u64) -> Result<()> {
    require!(!e.closed, WdError::CampaignClosed);
    e.closed = true;
    e.closed_at = now;
    if !e.snapshot {
        take_snapshot(e, c, vault, now, zakat_spent);
    }
    Ok(())
}

fn apply_proposal(p: &mut Proposal, c: &mut Campaign, e: &mut CampaignExt, vault: u64, now: i64, zakat_spent: u64) -> Result<()> {
    if p.kind == PROPOSAL_ROTATE {
        let i = signer_index(c, &p.old)?;
        require!(!c.signers.contains(&p.new), WdError::BadSigners);
        c.signers[i] = p.new;
    } else {
        close_now(e, c, vault, now, zakat_spent)?;
    }
    p.done = true;
    Ok(())
}

// ---------------------------------------------------------------- accounts

#[account]
#[derive(InitSpace)]
pub struct Campaign {
    pub id: u64,
    pub authority: Pubkey,
    pub mint: Pubkey,
    pub vault: Pubkey,
    /// 0 disaster, 1 education, 2 mosque, 3 animals, 4 trees, 5 scholarship
    pub category: u8,
    pub urgent: bool,
    pub goal: u64,
    pub raised: u64,
    pub spent: u64,
    pub donation_count: u64,
    pub invoice_count: u64,
    #[max_len(5)]
    pub signers: Vec<Pubkey>,
    pub threshold: u8,
    pub auditor: Pubkey,
    #[max_len(64)]
    pub title: String,
    pub created_at: i64,
    pub bump: u8,
    /// Appended in v2: part of `raised` that came in as zakat.
    pub zakat_raised: u64,
}

#[account]
#[derive(InitSpace)]
pub struct Donation {
    pub campaign: Pubkey,
    pub donor: Pubkey,
    pub amount: u64,
    pub index: u64,
    pub created_at: i64,
    pub bump: u8,
    /// Appended in v2: 0 general, 1 zakat, 2-5 other faith-based gifts.
    pub kind: u8,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, PartialEq, Eq, InitSpace)]
pub enum InvoiceStatus {
    Pending,
    Paid,
    Vetoed,
    /// v5: the campaign ended before the invoice was paid.
    Voided,
}

#[account]
#[derive(InitSpace)]
pub struct Invoice {
    pub campaign: Pubkey,
    pub index: u64,
    pub hash: [u8; 32],
    pub payee: Pubkey,
    pub amount: u64,
    #[max_len(96)]
    pub description: String,
    #[max_len(128)]
    pub uri: String,
    pub status: InvoiceStatus,
    /// bit i set = signers[i] approved
    pub approvals: u8,
    pub audited: bool,
    pub ai_score: u8,
    pub ai_held: bool,
    pub vetoed_by: Option<Pubkey>,
    pub created_at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct CreateCampaign<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(
        init, payer = authority, space = 8 + Campaign::INIT_SPACE,
        seeds = [b"campaign", id.to_le_bytes().as_ref()], bump
    )]
    pub campaign: Account<'info, Campaign>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(
        init, payer = authority,
        seeds = [b"vault", campaign.key().as_ref()], bump,
        token::mint = mint, token::authority = campaign, token::token_program = token_program
    )]
    pub vault: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Donate<'info> {
    #[account(mut)]
    pub donor: Signer<'info>,
    #[account(mut, has_one = mint, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = donor)]
    pub donor_token: InterfaceAccount<'info, TokenAccount>,
    #[account(
        init, payer = donor, space = 8 + Donation::INIT_SPACE,
        seeds = [b"donation", campaign.key().as_ref(), campaign.donation_count.to_le_bytes().as_ref()], bump
    )]
    pub donation: Account<'info, Donation>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(hash: [u8; 32])]
pub struct SubmitInvoice<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority)]
    pub campaign: Account<'info, Campaign>,
    #[account(
        init, payer = authority, space = 8 + Invoice::INIT_SPACE,
        seeds = [b"invoice", campaign.key().as_ref(), hash.as_ref()], bump
    )]
    pub invoice: Account<'info, Invoice>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Audit<'info> {
    pub auditor: Signer<'info>,
    #[account(has_one = auditor @ WdError::NotAuditor)]
    pub campaign: Account<'info, Campaign>,
    #[account(mut, has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
}

#[derive(Accounts)]
pub struct Review<'info> {
    pub signer: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(mut, has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
}

#[account]
#[derive(InitSpace)]
pub struct Badge {
    pub owner: Pubkey,
    pub category: u8,
    pub first_donation: Pubkey,
    pub claimed_at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
#[instruction(category: u8)]
pub struct ClaimBadge<'info> {
    #[account(mut)]
    pub donor: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(has_one = donor @ WdError::NotYourDonation, has_one = campaign)]
    pub donation: Account<'info, Donation>,
    #[account(
        init, payer = donor, space = 8 + Badge::INIT_SPACE,
        seeds = [b"badge", donor.key().as_ref(), &[category]], bump
    )]
    pub badge: Account<'info, Badge>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Execute<'info> {
    pub payer: Signer<'info>,
    #[account(mut, has_one = mint, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    #[account(mut, has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = invoice.payee)]
    pub payee_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    // v5: the campaign settings PDA may follow as a remaining account (see `execute`).
}

// ---------------------------------------------------------------- v5 accounts

#[account]
#[derive(InitSpace)]
pub struct CampaignExt {
    pub campaign: Pubkey,
    pub closed: bool,
    pub closed_at: i64,
    /// 0 = no deadline. After it, refunds open and nothing more is paid out.
    pub deadline: i64,
    pub audit_timeout: i64,
    pub fast_cap: u64,
    pub fast_daily_cap: u64,
    pub fast_day: i64,
    pub fast_spent_today: u64,
    pub snapshot: bool,
    pub refund_pool: u64,
    pub refund_base: u64,
    pub refund_cutoff: u64,
    pub refunded: u64,
    pub proposal_count: u64,
    pub bump: u8,
}

impl CampaignExt {
    pub fn ended(&self, now: i64) -> bool {
        self.closed || (self.deadline != 0 && now >= self.deadline)
    }
}

#[account]
#[derive(InitSpace)]
pub struct Proposal {
    pub campaign: Pubkey,
    pub nonce: u64,
    /// 0 rotate signer, 1 close campaign
    pub kind: u8,
    pub old: Pubkey,
    pub new: Pubkey,
    pub approvals: u8,
    pub done: bool,
    pub created_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Refund {
    pub donation: Pubkey,
    pub donor: Pubkey,
    pub amount: u64,
    pub at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct FastPayment {
    pub invoice: Pubkey,
    pub signer: Pubkey,
    pub amount: u64,
    pub at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitExt<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(init, payer = payer, space = 8 + CampaignExt::INIT_SPACE, seeds = [b"ext", campaign.key().as_ref()], bump)]
    pub ext: Account<'info, CampaignExt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Configure<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority, has_one = mint)]
    pub campaign: Account<'info, Campaign>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut, seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct CloseCampaign<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Propose<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,
    #[account(mut, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    #[account(
        init, payer = signer, space = 8 + Proposal::INIT_SPACE,
        seeds = [b"proposal", campaign.key().as_ref(), ext.proposal_count.to_le_bytes().as_ref()], bump
    )]
    pub proposal: Account<'info, Proposal>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ApproveProposal<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,
    #[account(mut, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    #[account(mut, has_one = campaign)]
    pub proposal: Account<'info, Proposal>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct VoidInvoice<'info> {
    pub campaign: Account<'info, Campaign>,
    #[account(seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    #[account(mut, has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
}

#[derive(Accounts)]
pub struct ClaimRefund<'info> {
    #[account(mut)]
    pub donor: Signer<'info>,
    #[account(has_one = mint, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    #[account(mut, seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    #[account(has_one = donor @ WdError::NotYourDonation, has_one = campaign)]
    pub donation: Account<'info, Donation>,
    #[account(
        init, payer = donor, space = 8 + Refund::INIT_SPACE,
        seeds = [b"refund", donation.key().as_ref()], bump
    )]
    pub refund: Account<'info, Refund>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = donor)]
    pub donor_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct FastPay<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,
    #[account(mut, has_one = mint, has_one = vault)]
    pub campaign: Account<'info, Campaign>,
    #[account(mut, seeds = [b"ext", campaign.key().as_ref()], bump = ext.bump)]
    pub ext: Account<'info, CampaignExt>,
    #[account(mut, has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
    #[account(
        init, payer = signer, space = 8 + FastPayment::INIT_SPACE,
        seeds = [b"fast", invoice.key().as_ref()], bump
    )]
    pub fast: Account<'info, FastPayment>,
    pub mint: InterfaceAccount<'info, Mint>,
    #[account(mut)]
    pub vault: InterfaceAccount<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = invoice.payee)]
    pub payee_token: InterfaceAccount<'info, TokenAccount>,
    pub token_program: Interface<'info, TokenInterface>,
    pub system_program: Program<'info, System>,
}

// ---------------------------------------------------------------- v6 accounts

#[account]
#[derive(InitSpace)]
pub struct Config {
    /// The verification desk (a separate key from the AI Auditor; can be a Squads vault).
    pub admin: Pubkey,
    /// Sandbox registrar: its entries carry `sandbox = true` and are shown as test entries.
    pub sandbox_admin: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Independent {
    pub wallet: Pubkey,
    #[max_len(48)]
    pub name: String,
    /// e.g. certified public accountant (mali müşavir), notary
    #[max_len(48)]
    pub title: String,
    #[max_len(64)]
    pub firm: String,
    #[max_len(32)]
    pub licence: String,
    pub verified_at: i64,
    pub active: bool,
    pub sandbox: bool,
    pub registrar: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Supplier {
    pub wallet: Pubkey,
    #[max_len(64)]
    pub legal_name: String,
    /// Turkish tax number, 10 ASCII digits (checksum checked on registration).
    pub vkn: [u8; 10],
    #[max_len(32)]
    pub city: String,
    pub verified_at: i64,
    pub active: bool,
    pub sandbox: bool,
    pub registrar: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Witness {
    pub wallet: Pubkey,
    #[max_len(48)]
    pub title: String,
    #[max_len(64)]
    pub institution: String,
    #[max_len(32)]
    pub city: String,
    pub verified_at: i64,
    pub active: bool,
    pub sandbox: bool,
    pub registrar: Pubkey,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Rules {
    pub campaign: Pubkey,
    pub independent: Pubkey,
    pub accepted: bool,
    pub adopted_at: i64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Delivery {
    pub invoice: Pubkey,
    pub witness: Pubkey,
    pub photo: [u8; 32],
    pub count: u32,
    /// 0 arrived in good condition, 1 some missing, 2 damaged
    pub condition: u8,
    pub at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitConfig<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(init, payer = payer, space = 8 + Config::INIT_SPACE, seeds = [b"config"], bump)]
    pub config: Account<'info, Config>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ WdError::NotDesk)]
    pub program: Program<'info, crate::program::Whitedon>,
    #[account(constraint = program_data.upgrade_authority_address == Some(payer.key()) @ WdError::NotDesk)]
    pub program_data: Account<'info, ProgramData>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetDesk<'info> {
    pub desk: Signer<'info>,
    #[account(mut, seeds = [b"config"], bump = config.bump, constraint = config.admin == desk.key() @ WdError::NotDesk)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct ApplyIndependent<'info> {
    #[account(mut)]
    pub wallet: Signer<'info>,
    #[account(init_if_needed, payer = wallet, space = 8 + Independent::INIT_SPACE, seeds = [b"independent", wallet.key().as_ref()], bump)]
    pub independent: Account<'info, Independent>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ApplySupplier<'info> {
    #[account(mut)]
    pub wallet: Signer<'info>,
    #[account(init_if_needed, payer = wallet, space = 8 + Supplier::INIT_SPACE, seeds = [b"supplier", wallet.key().as_ref()], bump)]
    pub supplier: Account<'info, Supplier>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ApplyWitness<'info> {
    #[account(mut)]
    pub wallet: Signer<'info>,
    #[account(init_if_needed, payer = wallet, space = 8 + Witness::INIT_SPACE, seeds = [b"witness", wallet.key().as_ref()], bump)]
    pub witness: Account<'info, Witness>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct VerifyEntry<'info> {
    pub desk: Signer<'info>,
    #[account(seeds = [b"config"], bump = config.bump)]
    pub config: Account<'info, Config>,
    /// CHECK: an Independent, Supplier or Witness account of this program; owner and type are checked in the handler.
    #[account(mut)]
    pub entry: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct AdoptRules<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority)]
    pub campaign: Account<'info, Campaign>,
    #[account(seeds = [b"independent", independent.wallet.as_ref()], bump = independent.bump)]
    pub independent: Account<'info, Independent>,
    #[account(init, payer = authority, space = 8 + Rules::INIT_SPACE, seeds = [b"rules", campaign.key().as_ref()], bump)]
    pub rules: Account<'info, Rules>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AcceptSeat<'info> {
    pub independent: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(mut, seeds = [b"rules", campaign.key().as_ref()], bump = rules.bump)]
    pub rules: Account<'info, Rules>,
}

#[derive(Accounts)]
pub struct ConfirmDelivery<'info> {
    #[account(mut)]
    pub witness: Signer<'info>,
    #[account(seeds = [b"witness", witness.key().as_ref()], bump = witness_reg.bump)]
    pub witness_reg: Account<'info, Witness>,
    pub invoice: Account<'info, Invoice>,
    #[account(init, payer = witness, space = 8 + Delivery::INIT_SPACE, seeds = [b"delivery", invoice.key().as_ref(), witness.key().as_ref()], bump)]
    pub delivery: Account<'info, Delivery>,
    pub system_program: Program<'info, System>,
}

// ---------------------------------------------------------------- v8 / v9 accounts

/// v9: who approved an invoice (one per signer and invoice).
#[account]
#[derive(InitSpace)]
pub struct Approval {
    pub invoice: Pubkey,
    pub signer: Pubkey,
    pub at: i64,
    pub bump: u8,
}

/// v9: when each signer seat of a campaign last changed hands.
#[account]
#[derive(InitSpace)]
pub struct SignerLog {
    pub campaign: Pubkey,
    pub rotated_at: [i64; MAX_SIGNERS],
    pub bump: u8,
}

#[derive(Accounts)]
pub struct ApproveSigned<'info> {
    #[account(mut)]
    pub signer: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(mut, has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
    #[account(init, payer = signer, space = 8 + Approval::INIT_SPACE, seeds = [b"approval", invoice.key().as_ref(), signer.key().as_ref()], bump)]
    pub approval: Account<'info, Approval>,
    pub system_program: Program<'info, System>,
}


#[account]
#[derive(InitSpace)]
pub struct ZakatLedger {
    pub campaign: Pubkey,
    /// Part of the campaign's zakat already paid out, to asnaf-tagged invoices only.
    pub zakat_spent: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct AsnafTag {
    pub invoice: Pubkey,
    /// 1 fuqara, 2 masakin, 3 amilin, 4 muallafa, 5 riqab, 6 gharimin, 7 fi sabilillah, 8 ibn as-sabil.
    pub asnaf: u8,
    pub bump: u8,
}

/// "I received it": only a hash (of the recipient's wallet, or of a one-time code) and the asnaf class.
#[account]
#[derive(InitSpace)]
pub struct Receipt {
    pub invoice: Pubkey,
    pub proof: [u8; 32],
    pub asnaf: u8,
    pub by_code: bool,
    pub confirmed: bool,
    /// The recipient's wallet (by wallet) or the witness who issued the code.
    pub issuer: Pubkey,
    pub at: i64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct InitZakatLedger<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(init, payer = payer, space = 8 + ZakatLedger::INIT_SPACE, seeds = [b"zakat", campaign.key().as_ref()], bump)]
    pub ledger: Account<'info, ZakatLedger>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct TagAsnaf<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(has_one = authority)]
    pub campaign: Account<'info, Campaign>,
    #[account(has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
    #[account(init, payer = authority, space = 8 + AsnafTag::INIT_SPACE, seeds = [b"asnaf", invoice.key().as_ref()], bump)]
    pub tag: Account<'info, AsnafTag>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(proof: [u8; 32])]
pub struct ConfirmReceipt<'info> {
    #[account(mut)]
    pub recipient: Signer<'info>,
    pub campaign: Account<'info, Campaign>,
    #[account(has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
    #[account(init, payer = recipient, space = 8 + Receipt::INIT_SPACE, seeds = [b"receipt", invoice.key().as_ref(), proof.as_ref()], bump)]
    pub receipt: Account<'info, Receipt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(proof: [u8; 32])]
pub struct IssueReceiptCode<'info> {
    #[account(mut)]
    pub witness: Signer<'info>,
    #[account(seeds = [b"witness", witness.key().as_ref()], bump = witness_reg.bump)]
    pub witness_reg: Account<'info, Witness>,
    pub campaign: Account<'info, Campaign>,
    #[account(has_one = campaign)]
    pub invoice: Account<'info, Invoice>,
    #[account(init, payer = witness, space = 8 + Receipt::INIT_SPACE, seeds = [b"receipt", invoice.key().as_ref(), proof.as_ref()], bump)]
    pub receipt: Account<'info, Receipt>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RedeemReceiptCode<'info> {
    pub payer: Signer<'info>,
    #[account(mut, seeds = [b"receipt", receipt.invoice.as_ref(), receipt.proof.as_ref()], bump = receipt.bump)]
    pub receipt: Account<'info, Receipt>,
}

#[error_code]
pub enum WdError {
    #[msg("Category must be 0-5")]
    BadCategory,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Text field is too long")]
    TooLong,
    #[msg("Signer list or threshold is invalid")]
    BadSigners,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Risk score must be 0-100")]
    BadScore,
    #[msg("Only the campaign's AI Auditor can audit")]
    NotAuditor,
    #[msg("Invoice is no longer pending")]
    NotPending,
    #[msg("Wallet is not a signer of this campaign")]
    NotASigner,
    #[msg("This signer already approved")]
    AlreadyApproved,
    #[msg("The AI Auditor has not reviewed this invoice yet")]
    NotAudited,
    #[msg("Not enough signer approvals")]
    NotEnoughApprovals,
    #[msg("Vault balance is too low")]
    InsufficientFunds,
    #[msg("Unknown donation kind")]
    BadKind,
    #[msg("This campaign cannot receive zakat")]
    ZakatNotEligible,
    #[msg("That donation receipt belongs to another wallet")]
    NotYourDonation,
    #[msg("The campaign is closed or past its deadline")]
    CampaignClosed,
    #[msg("The campaign has not ended yet")]
    NotClosed,
    #[msg("Invalid campaign settings")]
    BadConfig,
    #[msg("Over the disaster fast path cap")]
    OverFastCap,
    #[msg("Only the verification desk can do this")]
    NotDesk,
    #[msg("Tax number (VKN) is not valid")]
    BadVkn,
    #[msg("This campaign runs on the new rules: pass its Rules account")]
    RulesMissing,
    #[msg("The payee is not a supplier verified by the desk")]
    SupplierNotVerified,
    #[msg("The charity or a signer can never be paid")]
    PayeeNotAllowed,
    #[msg("The independent signer has not accepted the seat yet")]
    SeatNotAccepted,
    #[msg("The independent signer must approve this payout")]
    IndependentMustApprove,
    #[msg("The independent seat cannot be replaced; close the campaign instead")]
    IndependentSeat,
    #[msg("New rules can only be adopted before the first gift or invoice")]
    RulesTooLate,
    #[msg("The independent signer is not verified by the desk, or not a signer of this campaign")]
    IndependentNotVerified,
    #[msg("The witness is not verified by the desk")]
    WitnessNotVerified,
    #[msg("Already verified: ask the desk to revoke it before changing the details")]
    AlreadyVerified,
    #[msg("A sandbox test entry cannot be used in a real campaign")]
    SandboxEntry,
    #[msg("Zakat can only pay an invoice tagged with a class of zakat recipients (asnaf)")]
    ZakatNeedsAsnaf,
    #[msg("Paying an asnaf-tagged invoice needs the campaign's zakat ledger")]
    ZakatLedgerMissing,
    #[msg("Asnaf class must be 1-8 for a zakat campaign and 0 otherwise")]
    BadAsnaf,
    #[msg("The receipt proof does not match")]
    BadProof,
    #[msg("The Auditor held this invoice: it needs every signer, not the fast path")]
    HeldNotFast,
    #[msg("The campaign's signer log must be passed")]
    SignerLogMissing,
    #[msg("Unused zakat is held for review by the charity, not refunded by formula")]
    ZakatHeldForReview,
    #[msg("The recipient class does not match the invoice's asnaf tag")]
    AsnafMismatch,
    #[msg("An asnaf tag must come before any approval: the signers approve knowing it is zakat")]
    TagAfterApproval,
}
