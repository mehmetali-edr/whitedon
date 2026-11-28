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
        require!(inv.status == InvoiceStatus::Pending, WdError::NotPending);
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
        require!(inv.audited, WdError::NotAudited);
        let required = if inv.ai_held { c.signers.len() as u32 } else { c.threshold as u32 };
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
}
