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
    /// "needs every signer, not just the threshold".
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
        inv.ai_held = hold;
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
        require!(inv.approvals.count_ones() >= required, WdError::NotEnoughApprovals);
        require!(ctx.accounts.vault.amount >= inv.amount, WdError::InsufficientFunds);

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
        close_now(&mut ctx.accounts.ext, &ctx.accounts.campaign, vault, now)?;
        let a = &ctx.accounts;
        mark(&a.campaign.to_account_info(), &a.authority.to_account_info(), &a.system_program, true, a.ext.deadline)
    }

    /// A signer proposes a change: kind 0 = replace signer `old` with `new`, kind 1 = close the campaign.
    /// The proposer's approval counts; it applies when `threshold` signers agree.
    pub fn propose(ctx: Context<Propose>, kind: u8, old: Pubkey, new: Pubkey) -> Result<()> {
        require!(kind <= PROPOSAL_CLOSE, WdError::BadConfig);
        let now = Clock::get()?.unix_timestamp;
        require!(!ctx.accounts.ext.ended(now), WdError::CampaignClosed);
        let idx = signer_index(&ctx.accounts.campaign, &ctx.accounts.signer.key())?;
        if kind == PROPOSAL_ROTATE {
            signer_index(&ctx.accounts.campaign, &old)?;
            require!(!ctx.accounts.campaign.signers.contains(&new) && new != Pubkey::default(), WdError::BadSigners);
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
            apply_proposal(&mut ctx.accounts.proposal, &mut ctx.accounts.campaign, &mut ctx.accounts.ext, vault, now)?;
            if ctx.accounts.proposal.kind == PROPOSAL_CLOSE {
                let a = &ctx.accounts;
                mark(&a.campaign.to_account_info(), &a.signer.to_account_info(), &a.system_program, true, a.ext.deadline)?;
            }
        }
        Ok(())
    }

    pub fn approve_proposal(ctx: Context<ApproveProposal>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        require!(!ctx.accounts.proposal.done, WdError::NotPending);
        require!(!ctx.accounts.ext.ended(now), WdError::CampaignClosed);
        let idx = signer_index(&ctx.accounts.campaign, &ctx.accounts.signer.key())?;
        let bit = 1u8 << idx;
        require!(ctx.accounts.proposal.approvals & bit == 0, WdError::AlreadyApproved);
        ctx.accounts.proposal.approvals |= bit;
        if ctx.accounts.proposal.approvals.count_ones() >= ctx.accounts.campaign.threshold as u32 {
            let vault = ctx.accounts.vault.amount;
            apply_proposal(&mut ctx.accounts.proposal, &mut ctx.accounts.campaign, &mut ctx.accounts.ext, vault, now)?;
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
            take_snapshot(&mut ctx.accounts.ext, &ctx.accounts.campaign, vault_now, now);
        }
        let e = &ctx.accounts.ext;
        let d = &ctx.accounts.donation;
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
        require!(ctx.accounts.vault.amount >= amount, WdError::InsufficientFunds);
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
}

pub const KIND_ZAKAT: u8 = 1;
/// Faith-based gift kinds: 2 tithe (Christian), 3 tzedakah (Jewish), 4 dasvandh (Sikh), 5 dana (Hindu / Buddhist).
pub const KIND_MAX: u8 = 5;

/// Categories that may receive zakat: 0 disaster relief, 5 scholarships.
pub fn zakat_eligible(category: u8) -> bool {
    category == 0 || category == 5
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

/// v5 marker appended to a Campaign account: "WD" 5, closed (1 byte), deadline (i64 LE).
const MARK: &[u8; 3] = b"WD\x05";
const MARK_LEN: usize = 12;

fn mark_at(data: &[u8]) -> Option<usize> {
    let len = data.len();
    (len >= 8 + Campaign::INIT_SPACE + MARK_LEN && &data[len - MARK_LEN..len - MARK_LEN + 3] == MARK).then(|| len - MARK_LEN)
}

/// True if the campaign's marker says it is closed or past its deadline.
fn trailer_ended(info: &AccountInfo, now: i64) -> bool {
    let Ok(data) = info.try_borrow_data() else { return false };
    let Some(at) = mark_at(&data) else { return false };
    let deadline = i64::from_le_bytes(data[at + 4..at + 12].try_into().unwrap());
    data[at + 3] == 1 || (deadline != 0 && now >= deadline)
}

/// Writes (adding it the first time, rent paid by `payer`) the closure / deadline marker.
fn mark<'a>(info: &AccountInfo<'a>, payer: &AccountInfo<'a>, system: &Program<'a, System>, closed: bool, deadline: i64) -> Result<()> {
    let has = mark_at(&info.try_borrow_data()?).is_some();
    if !has {
        let new_len = info.data_len() + MARK_LEN;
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
    let at = data.len() - MARK_LEN;
    data[at..at + 3].copy_from_slice(MARK);
    data[at + 3] = closed as u8;
    data[at + 4..at + 12].copy_from_slice(&deadline.to_le_bytes());
    Ok(())
}

/// The settings account is optional for older campaigns: read it only if it exists.
fn read_ext(acc: &AccountInfo, program_id: &Pubkey) -> Option<CampaignExt> {
    if acc.owner != program_id || acc.data_is_empty() {
        return None;
    }
    let data = acc.try_borrow_data().ok()?;
    CampaignExt::try_deserialize(&mut &data[..]).ok()
}

fn take_snapshot(e: &mut CampaignExt, c: &Campaign, vault: u64, now: i64) {
    e.snapshot = true;
    e.refund_pool = vault;
    e.refund_base = c.raised;
    e.refund_cutoff = c.donation_count;
    if e.closed_at == 0 {
        e.closed_at = now;
    }
}

fn close_now(e: &mut CampaignExt, c: &Campaign, vault: u64, now: i64) -> Result<()> {
    require!(!e.closed, WdError::CampaignClosed);
    e.closed = true;
    e.closed_at = now;
    if !e.snapshot {
        take_snapshot(e, c, vault, now);
    }
    Ok(())
}

fn apply_proposal(p: &mut Proposal, c: &mut Campaign, e: &mut CampaignExt, vault: u64, now: i64) -> Result<()> {
    if p.kind == PROPOSAL_ROTATE {
        let i = signer_index(c, &p.old)?;
        require!(!c.signers.contains(&p.new), WdError::BadSigners);
        c.signers[i] = p.new;
    } else {
        close_now(e, c, vault, now)?;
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
}
