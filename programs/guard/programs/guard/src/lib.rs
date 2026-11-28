//! guard v1 — « l'agent ne peut pas acheter un rug ».
//!
//! Le coffre PDA (`["vault", owner]`) est le trader sur Manifest : l'agent ne détient jamais les fonds.
//! Chaque ACHAT exige une attestation de risque signée en Ed25519 par `config.oracle`, placée dans
//! l'instruction précompilée juste avant, et lue via le sysvar Instructions (format : ATTESTATION.md).
//!
//! Le programme revérifie ensuite sur la chaîne, sans croire le serveur : autorités du mint,
//! mint de base du marché, kill switch, taille, bande de prix et budget du jour.
//! Les VENTES ne demandent jamais d'attestation : on doit toujours pouvoir sortir.
//!
//! Flux ambre : `request_buy` (agent) stocke l'attestation vérifiée dans un compte `BuyRequest`,
//! puis `approve_buy` (propriétaire, au téléphone) exécute la CPI et ferme la demande.
//!
//! Note journal : un refus on-chain fait échouer la transaction, donc n'émet aucun événement.
//! C'est le serveur qui journalise le refus à partir du code d'erreur et de la signature.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    instruction::{AccountMeta, Instruction},
    program::invoke_signed,
};
use solana_instructions_sysvar::{load_current_index_checked, load_instruction_at_checked};

declare_id!("6d6qg9JWf6ziicgJPoFFNk2GSM1qWJVcYKAGKcsdHC2m");

pub const MANIFEST: Pubkey = pubkey!("MNFSTqtC93rEfYHB6hF82sKdZpUDFWkViLByLd1k1Ms");
pub const ED25519_PROGRAM: Pubkey = pubkey!("Ed25519SigVerify111111111111111111111111111");
pub const IX_SYSVAR: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");
pub const TOKEN_PROGRAM: Pubkey = pubkey!("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
pub const TOKEN_2022_PROGRAM: Pubkey = pubkey!("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");

/// Discriminant de `batch_update` chez Manifest (place/cancel en lot).
const BATCH_UPDATE: u8 = 6;
/// Discriminants Manifest autorisés par `fund` (vérifiés avec le SDK : ClaimSeat = 1, Deposit = 2).
const MANIFEST_CLAIM_SEAT: u8 = 1;
const MANIFEST_DEPOSIT: u8 = 2;
/// Types d'ordre Manifest (SDK : Limit = 0, ImmediateOrCancel = 1).
const MANIFEST_LIMIT: u8 = 0;
const MANIFEST_IOC: u8 = 1;
/// Le propriétaire a 10 minutes après la demande pour approuver un achat ambre.
const APPROVAL_WINDOW_S: i64 = 600;
/// Frais de transfert Token-2022 au-delà desquels on refuse (5 %).
const MAX_TRANSFER_FEE_BPS: u16 = 500;
/// Domaine de l'attestation v1.
const DOMAIN: &[u8; 5] = b"SIFT1";

// Disposition du message signé (ATTESTATION.md, gelée) : magic 5 | config 32 | mint 32 |
// verdict 1 | reasons_hash 32 | mantisse 4 | exposant 1 | expiration 8.
const OFF_CONFIG: usize = 5;
const OFF_MINT: usize = 37;
const OFF_VERDICT: usize = 69;
const OFF_REASONS_HASH: usize = 70;
const OFF_PRICE_MANTISSA: usize = 102;
const OFF_PRICE_EXPONENT: usize = 106;
const OFF_EXPIRES_AT: usize = 107;
pub const MSG_LEN: usize = 115;

pub const VERDICT_GREEN: u8 = 0;
pub const VERDICT_AMBER: u8 = 1;
pub const VERDICT_RED: u8 = 2;

const SECONDS_PER_DAY: i64 = 86_400;
/// Offset du mint de base dans l'en-tête `MarketFixed` de Manifest.
const MARKET_BASE_MINT_OFFSET: usize = 16;

#[program]
pub mod guard {
    use super::*;

    /// Crée le coffre et fixe les limites signées par le propriétaire.
    /// `daily_budget` est en atomes de quote (l'unité dans laquelle l'agent paie sur Manifest).
    pub fn init(
        ctx: Context<Init>,
        bot: Pubkey,
        oracle: Pubkey,
        collar_bps: u16,
        max_base_atoms: u64,
        daily_budget: u64,
        ref_mantissa: u32,
        ref_exponent: i8,
        max_quote_per_trade: u64,
    ) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.owner = ctx.accounts.owner.key();
        c.bot = bot;
        c.oracle = oracle;
        c.collar_bps = collar_bps;
        c.max_base_atoms = max_base_atoms;
        c.daily_budget = daily_budget;
        c.ref_mantissa = ref_mantissa;
        c.ref_exponent = ref_exponent;
        c.killed = false;
        c.vault_bump = ctx.bumps.vault;
        c.max_quote_per_trade = max_quote_per_trade;
        Ok(())
    }

    /// Achat vert (ou ambre co-signé) : attestation + contrôles on-chain, puis CPI Manifest.
    pub fn buy(ctx: Context<Trade>, base_atoms: u64, price_mantissa: u32, price_exponent: i8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let config_key = ctx.accounts.config.key();
        let mint = ctx.accounts.mint.key();
        {
            let c = &ctx.accounts.config;
            require!(!c.killed, G::Killed);
            require!(base_atoms <= c.max_base_atoms, G::TooBig);
            check_mint_is_market_base(&ctx.accounts.market, &mint)?;
            check_mint_authorities(&ctx.accounts.mint)?;
        }
        let a = read_attestation(&ctx.accounts.instructions, &ctx.accounts.config.oracle, &config_key)?
            .ok_or(G::NoAttestation)?;
        require!(a.mint == mint, G::AttestationMintMismatch);
        require!(a.expires_at >= now, G::AttestationExpired);
        match a.verdict {
            VERDICT_GREEN => {}
            VERDICT_AMBER => {
                let ok = ctx.accounts.approver.as_ref().map(|s| s.key() == ctx.accounts.config.owner).unwrap_or(false);
                require!(ok, G::NeedsOwnerApproval);
            }
            _ => return err!(G::TokenFlagged),
        }
        check_collar(ctx.accounts.config.collar_bps, price_mantissa, price_exponent, a.price_mantissa, a.price_exponent)?;

        let notional = quote_notional(base_atoms, price_mantissa, price_exponent)?;
        require!(notional <= ctx.accounts.config.max_quote_per_trade, G::TooBig);
        charge_budget(&mut ctx.accounts.config, notional, now)?;
        let a_ = &ctx.accounts;
        place_order(&a_.vault, &a_.market, &a_.system_program, &a_.manifest_program, &a_.config, base_atoms, price_mantissa, price_exponent, true)?;

        emit!(Buy {
            mint,
            base_atoms,
            price_mantissa,
            price_exponent,
            verdict: a.verdict,
            reasons_hash: a.reasons_hash,
        });
        Ok(())
    }

    /// Vente : jamais bloquée par le verdict (on doit pouvoir sortir) ; kill, taille et bande s'appliquent.
    /// Bande autour du prix attesté s'il y en a un, sinon autour de la référence fixée par le propriétaire.
    pub fn sell(ctx: Context<Trade>, base_atoms: u64, price_mantissa: u32, price_exponent: i8) -> Result<()> {
        let config_key = ctx.accounts.config.key();
        let mint = ctx.accounts.mint.key();
        let c = &ctx.accounts.config;
        require!(!c.killed, G::Killed);
        require!(base_atoms <= c.max_base_atoms, G::TooBig);
        check_mint_is_market_base(&ctx.accounts.market, &mint)?;
        // Lecture tolérante : une attestation absente, périmée ou d'un autre coffre ne bloque pas une vente.
        let (rm, re) = match read_attestation(&ctx.accounts.instructions, &c.oracle, &config_key).ok().flatten() {
            Some(a) if a.mint == mint && a.expires_at >= Clock::get()?.unix_timestamp => (a.price_mantissa, a.price_exponent),
            _ => (c.ref_mantissa, c.ref_exponent),
        };
        check_collar(c.collar_bps, price_mantissa, price_exponent, rm, re)?;
        let a_ = &ctx.accounts;
        place_order(&a_.vault, &a_.market, &a_.system_program, &a_.manifest_program, &a_.config, base_atoms, price_mantissa, price_exponent, false)?;

        emit!(Sell { mint, base_atoms, price_mantissa, price_exponent });
        Ok(())
    }

    /// Demande d'achat ambre : l'agent stocke une attestation ambre vérifiée, le propriétaire tranchera.
    pub fn request_buy(ctx: Context<RequestBuy>, base_atoms: u64, price_mantissa: u32, price_exponent: i8) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let config_key = ctx.accounts.config.key();
        let mint = ctx.accounts.mint.key();
        {
            let c = &ctx.accounts.config;
            require!(!c.killed, G::Killed);
            require!(base_atoms <= c.max_base_atoms, G::TooBig);
            check_mint_is_market_base(&ctx.accounts.market, &mint)?;
            check_mint_authorities(&ctx.accounts.mint)?;
        }
        let a = read_attestation(&ctx.accounts.instructions, &ctx.accounts.config.oracle, &config_key)?
            .ok_or(G::NoAttestation)?;
        require!(a.mint == mint, G::AttestationMintMismatch);
        require!(a.expires_at >= now, G::AttestationExpired);
        // Une demande n'a de sens que pour l'ambre : le vert s'exécute, le rouge ne s'exécute jamais.
        require!(a.verdict == VERDICT_AMBER, G::NotAmberVerdict);
        check_collar(ctx.accounts.config.collar_bps, price_mantissa, price_exponent, a.price_mantissa, a.price_exponent)?;
        require!(quote_notional(base_atoms, price_mantissa, price_exponent)? <= ctx.accounts.config.max_quote_per_trade, G::TooBig);

        let nonce = ctx.accounts.config.request_nonce;
        let r = &mut ctx.accounts.request;
        r.config = config_key;
        r.mint = mint;
        r.base_atoms = base_atoms;
        r.price_mantissa = price_mantissa;
        r.price_exponent = price_exponent;
        r.verdict = a.verdict;
        r.reasons_hash = a.reasons_hash;
        r.expires_at = a.expires_at;
        r.created_at = now;
        r.nonce = nonce;
        r.bump = ctx.bumps.request;
        ctx.accounts.config.request_nonce = nonce.checked_add(1).ok_or(G::NonceOverflow)?;

        emit!(BuyRequested {
            mint,
            base_atoms,
            price_mantissa,
            price_exponent,
            verdict: a.verdict,
            reasons_hash: a.reasons_hash,
            expires_at: a.expires_at,
            nonce,
        });
        Ok(())
    }

    /// Pouce du propriétaire sur une demande ambre : revérifie tout, exécute l'ordre, ferme la demande.
    pub fn approve_buy(ctx: Context<ApproveBuy>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let c = &ctx.accounts.config;
        require!(!c.killed, G::Killed);
        let r = &ctx.accounts.request;
        require!(r.created_at + APPROVAL_WINDOW_S >= now, G::ApprovalWindowClosed);
        require!(r.verdict == VERDICT_AMBER, G::NotAmberVerdict);
        // L'état on-chain a pu changer entre la demande et le pouce : on revérifie.
        require!(ctx.accounts.mint.key() == r.mint, G::AttestationMintMismatch);
        check_mint_is_market_base(&ctx.accounts.market, &r.mint)?;
        check_mint_authorities(&ctx.accounts.mint)?;
        check_collar(c.collar_bps, r.price_mantissa, r.price_exponent, r.price_mantissa, r.price_exponent)?;

        let notional = quote_notional(r.base_atoms, r.price_mantissa, r.price_exponent)?;
        require!(notional <= ctx.accounts.config.max_quote_per_trade, G::TooBig);
        charge_budget(&mut ctx.accounts.config, notional, now)?;
        let (mint, base_atoms, price_mantissa, price_exponent, nonce, verdict) =
            (r.mint, r.base_atoms, r.price_mantissa, r.price_exponent, r.nonce, r.verdict);
        let a_ = &ctx.accounts;
        place_order(&a_.vault, &a_.market, &a_.system_program, &a_.manifest_program, &a_.config, base_atoms, price_mantissa, price_exponent, true)?;

        emit!(BuyApproved { mint, base_atoms, price_mantissa, price_exponent, verdict, nonce });
        Ok(())
    }

    /// Le propriétaire annule une demande ambre ; le loyer retourne au propriétaire (`close`).
    pub fn cancel_buy(ctx: Context<CancelBuy>) -> Result<()> {
        emit!(BuyCancelled { mint: ctx.accounts.request.mint, nonce: ctx.accounts.request.nonce });
        Ok(())
    }

    /// Kill switch, signé par le propriétaire (le téléphone) : bloque l'agent et annule les ordres donnés.
    pub fn kill(ctx: Context<Kill>, order_seq_numbers: Vec<u64>) -> Result<()> {
        ctx.accounts.config.killed = true;
        let mut data = vec![BATCH_UPDATE, 0];
        data.extend_from_slice(&(order_seq_numbers.len() as u32).to_le_bytes());
        for s in order_seq_numbers.iter() {
            data.extend_from_slice(&s.to_le_bytes());
            data.push(0);
        }
        data.extend_from_slice(&0u32.to_le_bytes());
        // Sans ordre à annuler, le kill ne fait que poser le drapeau : le bouton rouge doit marcher même si le
        // téléphone ne connaît aucun marché (le compte `market` est alors ignoré).
        if !order_seq_numbers.is_empty() {
            cpi(&ctx.accounts.vault, &ctx.accounts.market, &ctx.accounts.system_program, &ctx.accounts.manifest_program, &ctx.accounts.config, data)?;
        }
        emit!(KillSwitch { killed: true });
        Ok(())
    }

    /// Levée du kill, propriétaire seul : l'agent peut de nouveau trader.
    pub fn unkill(ctx: Context<OwnerOnly>) -> Result<()> {
        ctx.accounts.config.killed = false;
        emit!(KillSwitch { killed: false });
        Ok(())
    }

    /// Changement de clé de l'oracle, propriétaire seul (correctif si la clé est volée).
    pub fn set_oracle(ctx: Context<OwnerOnly>, oracle: Pubkey) -> Result<()> {
        ctx.accounts.config.oracle = oracle;
        emit!(OracleChanged { oracle });
        Ok(())
    }

    /// Alimentation sans permission : n'importe qui peut faire réserver un siège au coffre, ou faire déposer
    /// au coffre SES PROPRES tokens sur un marché Manifest. Seules ClaimSeat et Deposit passent : le coffre
    /// signe, donc seul un compte de tokens dont il est l'autorité peut être débité, et les fonds arrivent
    /// sur le siège du coffre. Placer un ordre ou retirer reste impossible ici (`buy` / `sell` / `forward`).
    /// Le téléphone n'a donc à signer que la création du coffre, les approbations et le kill.
    pub fn fund<'info>(ctx: Context<'info, Fund<'info>>, data: Vec<u8>) -> Result<()> {
        require!(!data.is_empty() && (data[0] == MANIFEST_CLAIM_SEAT || data[0] == MANIFEST_DEPOSIT), G::FundOpNotAllowed);
        let vault = ctx.accounts.vault.key();
        let metas: Vec<AccountMeta> = ctx.remaining_accounts.iter().filter(|a| *a.key != MANIFEST).map(|a| AccountMeta {
            pubkey: *a.key,
            is_signer: a.is_signer || *a.key == vault,
            is_writable: a.is_writable,
        }).collect();
        let ix = Instruction { program_id: MANIFEST, accounts: metas, data };
        let owner = ctx.accounts.config.owner;
        let seeds: &[&[u8]] = &[b"vault", owner.as_ref(), &[ctx.accounts.config.vault_bump]];
        let mut infos = ctx.remaining_accounts.to_vec();
        infos.push(ctx.accounts.vault.to_account_info());
        invoke_signed(&ix, &infos, &[seeds])?;
        Ok(())
    }

    /// Le propriétaire fait passer une instruction Manifest brute signée par le coffre (siège, dépôt, retrait).
    pub fn forward<'info>(ctx: Context<'info, Forward<'info>>, data: Vec<u8>) -> Result<()> {
        let vault = ctx.accounts.vault.key();
        let metas: Vec<AccountMeta> = ctx.remaining_accounts.iter().filter(|a| *a.key != MANIFEST).map(|a| AccountMeta {
            pubkey: *a.key,
            is_signer: a.is_signer || *a.key == vault,
            is_writable: a.is_writable,
        }).collect();
        let ix = Instruction { program_id: MANIFEST, accounts: metas, data };
        let owner = ctx.accounts.config.owner;
        let seeds: &[&[u8]] = &[b"vault", owner.as_ref(), &[ctx.accounts.config.vault_bump]];
        let mut infos = ctx.remaining_accounts.to_vec();
        infos.push(ctx.accounts.vault.to_account_info());
        invoke_signed(&ix, &infos, &[seeds])?;
        Ok(())
    }
}

pub struct Attestation {
    pub mint: Pubkey,
    pub verdict: u8,
    pub reasons_hash: [u8; 32],
    pub price_mantissa: u32,
    pub price_exponent: i8,
    pub expires_at: i64,
}

/// Lit l'instruction précompilée Ed25519 placée juste avant la nôtre. `None` s'il n'y en a pas.
/// Refuse toute instruction Ed25519 dont la clé, la signature ou le message pointent vers une AUTRE
/// instruction (index différent de u16::MAX) : sinon un attaquant ferait vérifier des octets choisis ailleurs.
/// Refuse aussi un message qui ne lie pas le coffre (`config`) à cette attestation.
fn read_attestation(ix_sysvar: &UncheckedAccount, oracle: &Pubkey, config: &Pubkey) -> Result<Option<Attestation>> {
    let current = load_current_index_checked(&ix_sysvar.to_account_info())?;
    if current == 0 {
        return Ok(None);
    }
    let prev = load_instruction_at_checked((current - 1) as usize, &ix_sysvar.to_account_info())?;
    if prev.program_id != ED25519_PROGRAM {
        return Ok(None);
    }
    let d = &prev.data;
    require!(d.len() >= 16 && d[0] == 1, G::BadAttestation);
    let rd = |o: usize| u16::from_le_bytes([d[o], d[o + 1]]) as usize;
    let (sig_off, sig_ix, pk_off, pk_ix, msg_off, msg_len, msg_ix) = (rd(2), rd(4), rd(6), rd(8), rd(10), rd(12), rd(14));
    require!(sig_ix == u16::MAX as usize && pk_ix == u16::MAX as usize && msg_ix == u16::MAX as usize, G::BadAttestation);
    require!(sig_off + 64 <= d.len() && pk_off + 32 <= d.len() && msg_off + msg_len <= d.len(), G::BadAttestation);
    require!(&d[pk_off..pk_off + 32] == oracle.as_ref(), G::WrongOracle);
    require!(msg_len == MSG_LEN, G::BadAttestation);
    let m = &d[msg_off..msg_off + msg_len];
    require!(&m[0..5] == DOMAIN, G::BadAttestation);
    require!(&m[OFF_CONFIG..OFF_CONFIG + 32] == config.as_ref(), G::AttestationConfigMismatch);
    Ok(Some(Attestation {
        mint: Pubkey::new_from_array(m[OFF_MINT..OFF_MINT + 32].try_into().unwrap()),
        verdict: m[OFF_VERDICT],
        reasons_hash: m[OFF_REASONS_HASH..OFF_REASONS_HASH + 32].try_into().unwrap(),
        price_mantissa: u32::from_le_bytes(m[OFF_PRICE_MANTISSA..OFF_PRICE_MANTISSA + 4].try_into().unwrap()),
        price_exponent: m[OFF_PRICE_EXPONENT] as i8,
        expires_at: i64::from_le_bytes(m[OFF_EXPIRES_AT..OFF_EXPIRES_AT + 8].try_into().unwrap()),
    }))
}

/// Lecture directe du compte de mint (SPL Token ou Token-2022, mêmes 82 premiers octets) :
/// COption<Pubkey> autorité de création aux octets 0..36, autorité de gel aux octets 46..82.
fn check_mint_authorities(mint: &UncheckedAccount) -> Result<()> {
    require!(*mint.owner == TOKEN_PROGRAM || *mint.owner == TOKEN_2022_PROGRAM, G::NotATokenMint);
    let d = mint.try_borrow_data()?;
    require!(d.len() >= 82 && d[45] == 1, G::NotATokenMint);
    require!(d[0..4] == [0, 0, 0, 0], G::MintAuthorityActive);
    require!(d[46..50] == [0, 0, 0, 0], G::FreezeAuthorityActive);
    if *mint.owner == TOKEN_2022_PROGRAM && d.len() > 166 {
        check_token2022_extensions(&d)?;
    }
    Ok(())
}

/// Extensions Token-2022 qui piègent l'acheteur, lues dans le TLV du compte de mint (après 165 octets + type de
/// compte) : délégué permanent (le créateur reprend tes tokens), transfer hook (il peut bloquer la revente),
/// non transférable, comptes gelés par défaut, frais de transfert au-delà de 5 %.
fn check_token2022_extensions(d: &[u8]) -> Result<()> {
    require!(d[165] == 1, G::NotATokenMint); // type de compte : Mint
    let mut o = 166;
    while o + 4 <= d.len() {
        let ty = u16::from_le_bytes([d[o], d[o + 1]]);
        let len = u16::from_le_bytes([d[o + 2], d[o + 3]]) as usize;
        let v0 = o + 4;
        require!(v0 + len <= d.len(), G::NotATokenMint);
        let v = &d[v0..v0 + len];
        let nonzero = |s: &[u8]| s.iter().any(|b| *b != 0);
        match ty {
            0 => break, // Uninitialized : fin des extensions
            1 if len >= 108 => {
                // TransferFeeConfig : autorités 32 + 32, retenu 8, ancien barème (époque 8, max 8, bps 2), nouveau barème
                let older = u16::from_le_bytes([v[88], v[89]]);
                let newer = u16::from_le_bytes([v[106], v[107]]);
                require!(older <= MAX_TRANSFER_FEE_BPS && newer <= MAX_TRANSFER_FEE_BPS, G::HighTransferFee);
            }
            6 if len >= 1 => require!(v[0] != 2, G::DefaultFrozen), // DefaultAccountState : 2 = Frozen
            9 => return err!(G::NonTransferable),
            12 if len >= 32 => require!(!nonzero(&v[0..32]), G::PermanentDelegate),
            14 if len >= 64 => require!(!nonzero(&v[32..64]), G::TransferHook), // autorité 32 | programme 32
            _ => {}
        }
        o = v0 + len;
    }
    Ok(())
}

fn check_mint_is_market_base(market: &UncheckedAccount, mint: &Pubkey) -> Result<()> {
    require!(*market.owner == MANIFEST, G::NotAManifestMarket);
    let d = market.try_borrow_data()?;
    require!(d.len() >= MARKET_BASE_MINT_OFFSET + 32, G::NotAManifestMarket);
    require!(&d[MARKET_BASE_MINT_OFFSET..MARKET_BASE_MINT_OFFSET + 32] == mint.as_ref(), G::MintMarketMismatch);
    Ok(())
}

fn check_collar(collar_bps: u16, pm: u32, pe: i8, rm: u32, re: i8) -> Result<()> {
    require!(pe == re, G::BadExponent);
    let (p, r) = (pm as u128, rm as u128);
    let dev = if p > r { p - r } else { r - p };
    require!(dev * 10_000 <= r * collar_bps as u128, G::OutsideCollar);
    Ok(())
}

/// Valeur en atomes de quote d'un ordre : `base_atoms × mantisse × 10^exposant`.
/// Arrondi au supérieur : on ne sous-estime jamais ce que l'agent engage.
fn quote_notional(base_atoms: u64, mantissa: u32, exponent: i8) -> Result<u64> {
    let (b, m) = (base_atoms as u128, mantissa as u128);
    let n = if exponent <= 0 {
        let scale = 10u128.checked_pow((-(exponent as i16)) as u32).ok_or(G::PriceOverflow)?;
        b.checked_mul(m).and_then(|v| v.checked_add(scale - 1)).ok_or(G::PriceOverflow)? / scale
    } else {
        let scale = 10u128.checked_pow(exponent as u32).ok_or(G::PriceOverflow)?;
        b.checked_mul(m).and_then(|v| v.checked_mul(scale)).ok_or(G::PriceOverflow)?
    };
    u64::try_from(n).map_err(|_| error!(G::PriceOverflow))
}

/// Budget journalier en atomes de quote, remis à zéro quand le jour UTC change.
fn charge_budget(c: &mut Config, notional: u64, now: i64) -> Result<()> {
    let today = now.div_euclid(SECONDS_PER_DAY);
    if c.day_start_ts.div_euclid(SECONDS_PER_DAY) != today {
        c.spent_today = 0;
        c.day_start_ts = today * SECONDS_PER_DAY;
    }
    let spent = c.spent_today.checked_add(notional).ok_or(G::BudgetOverflow)?;
    require!(spent <= c.daily_budget, G::DailyBudgetExceeded);
    c.spent_today = spent;
    Ok(())
}

#[allow(clippy::too_many_arguments)]
fn place_order<'info>(vault: &UncheckedAccount<'info>, market: &UncheckedAccount<'info>, sys: &Program<'info, System>,
                      manifest: &UncheckedAccount<'info>, c: &Config, base_atoms: u64, price_mantissa: u32,
                      price_exponent: i8, is_bid: bool) -> Result<()> {
    let mut data = vec![BATCH_UPDATE, 0];
    data.extend_from_slice(&0u32.to_le_bytes());
    data.extend_from_slice(&1u32.to_le_bytes());
    data.extend_from_slice(&base_atoms.to_le_bytes());
    data.extend_from_slice(&price_mantissa.to_le_bytes());
    data.push(price_exponent as u8);
    data.push(is_bid as u8);
    data.extend_from_slice(&0u32.to_le_bytes());
    // Achat : ImmediateOrCancel (exécuté tout de suite ou annulé, jamais posé sur le carnet où il pourrait
    // s'exécuter plus tard, après un changement de verdict). Vente : Limit (peut rester en attente).
    data.push(if is_bid { MANIFEST_IOC } else { MANIFEST_LIMIT });
    cpi(vault, market, sys, manifest, c, data)
}

fn cpi<'info>(vault: &UncheckedAccount<'info>, market: &UncheckedAccount<'info>, sys: &Program<'info, System>,
              manifest: &UncheckedAccount<'info>, c: &Config, data: Vec<u8>) -> Result<()> {
    let ix = Instruction {
        program_id: MANIFEST,
        accounts: vec![
            AccountMeta::new(vault.key(), true),
            AccountMeta::new(market.key(), false),
            AccountMeta::new_readonly(sys.key(), false),
        ],
        data,
    };
    let seeds: &[&[u8]] = &[b"vault", c.owner.as_ref(), &[c.vault_bump]];
    invoke_signed(&ix, &[vault.to_account_info(), market.to_account_info(), sys.to_account_info(), manifest.to_account_info()], &[seeds])?;
    Ok(())
}

#[account]
#[derive(InitSpace)]
pub struct Config {
    /// Le téléphone : seul à tuer, relancer, changer l'oracle et approuver l'ambre.
    pub owner: Pubkey,
    /// L'agent : seul à appeler buy / sell / request_buy.
    pub bot: Pubkey,
    /// Clé qui signe les attestations de risque.
    pub oracle: Pubkey,
    pub collar_bps: u16,
    pub max_base_atoms: u64,
    /// Budget en atomes de quote (USDC de devnet) par jour UTC.
    pub daily_budget: u64,
    pub spent_today: u64,
    /// Minuit UTC du jour en cours (0 = jamais chargé).
    pub day_start_ts: i64,
    pub ref_mantissa: u32,
    pub ref_exponent: i8,
    pub killed: bool,
    pub vault_bump: u8,
    /// Compteur des demandes d'achat, pour dériver une adresse unique par demande.
    pub request_nonce: u64,
    /// Plafond par ordre en atomes de quote (le mandat « 0,5 SOL par coin » est un plafond en valeur).
    pub max_quote_per_trade: u64,
}

/// Demande d'achat ambre en attente du propriétaire.
#[account]
#[derive(InitSpace)]
pub struct BuyRequest {
    pub config: Pubkey,
    pub mint: Pubkey,
    pub base_atoms: u64,
    pub price_mantissa: u32,
    pub price_exponent: i8,
    /// Verdict de l'attestation vérifiée au moment de la demande (toujours ambre).
    pub verdict: u8,
    pub reasons_hash: [u8; 32],
    pub expires_at: i64,
    pub created_at: i64,
    pub nonce: u64,
    pub bump: u8,
}

#[derive(Accounts)]
pub struct Init<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(init, payer = owner, space = 8 + Config::INIT_SPACE, seeds = [b"cfg", owner.key().as_ref()], bump)]
    pub config: Account<'info, Config>,
    /// CHECK: PDA sans données, possédé par le System Program ; c'est lui le trader sur Manifest.
    #[account(seeds = [b"vault", owner.key().as_ref()], bump)]
    pub vault: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Trade<'info> {
    pub bot: Signer<'info>,
    #[account(mut, has_one = bot)]
    pub config: Account<'info, Config>,
    /// CHECK: vérifié par les seeds
    #[account(mut, seeds = [b"vault", config.owner.as_ref()], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: propriétaire Manifest et mint de base vérifiés dans le code
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: programme propriétaire et autorités vérifiés dans le code
    pub mint: UncheckedAccount<'info>,
    /// CHECK: adresse fixée (sysvar Instructions)
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    /// CHECK: adresse fixée
    #[account(address = MANIFEST)]
    pub manifest_program: UncheckedAccount<'info>,
    /// Signature du propriétaire, exigée seulement pour un verdict ambre.
    pub approver: Option<Signer<'info>>,
}

#[derive(Accounts)]
pub struct RequestBuy<'info> {
    #[account(mut)]
    pub bot: Signer<'info>,
    #[account(mut, has_one = bot)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = bot,
        space = 8 + BuyRequest::INIT_SPACE,
        seeds = [b"req", config.key().as_ref(), mint.key().as_ref(), &config.request_nonce.to_le_bytes()],
        bump
    )]
    pub request: Account<'info, BuyRequest>,
    /// CHECK: propriétaire Manifest et mint de base vérifiés dans le code
    pub market: UncheckedAccount<'info>,
    /// CHECK: programme propriétaire et autorités vérifiés dans le code
    pub mint: UncheckedAccount<'info>,
    /// CHECK: adresse fixée (sysvar Instructions)
    #[account(address = IX_SYSVAR)]
    pub instructions: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ApproveBuy<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner)]
    pub config: Account<'info, Config>,
    /// CHECK: vérifié par les seeds
    #[account(mut, seeds = [b"vault", config.owner.as_ref()], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: propriétaire Manifest et mint de base vérifiés dans le code
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    /// CHECK: programme propriétaire et autorités vérifiés dans le code
    pub mint: UncheckedAccount<'info>,
    #[account(
        mut,
        close = owner,
        seeds = [b"req", config.key().as_ref(), request.mint.as_ref(), &request.nonce.to_le_bytes()],
        bump = request.bump,
        constraint = request.config == config.key() @ G::WrongRequestConfig
    )]
    pub request: Account<'info, BuyRequest>,
    pub system_program: Program<'info, System>,
    /// CHECK: adresse fixée
    #[account(address = MANIFEST)]
    pub manifest_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CancelBuy<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(has_one = owner)]
    pub config: Account<'info, Config>,
    #[account(
        mut,
        close = owner,
        seeds = [b"req", config.key().as_ref(), request.mint.as_ref(), &request.nonce.to_le_bytes()],
        bump = request.bump,
        constraint = request.config == config.key() @ G::WrongRequestConfig
    )]
    pub request: Account<'info, BuyRequest>,
}

#[derive(Accounts)]
pub struct Kill<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner)]
    pub config: Account<'info, Config>,
    /// CHECK: vérifié par les seeds
    #[account(mut, seeds = [b"vault", owner.key().as_ref()], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: vérifié par Manifest
    #[account(mut)]
    pub market: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    /// CHECK: adresse fixée
    #[account(address = MANIFEST)]
    pub manifest_program: UncheckedAccount<'info>,
}

/// Comptes des instructions réservées au propriétaire (unkill, set_oracle).
#[derive(Accounts)]
pub struct OwnerOnly<'info> {
    pub owner: Signer<'info>,
    #[account(mut, has_one = owner)]
    pub config: Account<'info, Config>,
}

/// Comptes de `fund` : n'importe quel payeur ; le coffre est vérifié par ses seeds.
#[derive(Accounts)]
pub struct Fund<'info> {
    pub payer: Signer<'info>,
    pub config: Account<'info, Config>,
    /// CHECK: vérifié par les seeds
    #[account(mut, seeds = [b"vault", config.owner.as_ref()], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Forward<'info> {
    pub owner: Signer<'info>,
    #[account(has_one = owner)]
    pub config: Account<'info, Config>,
    /// CHECK: vérifié par les seeds
    #[account(mut, seeds = [b"vault", owner.key().as_ref()], bump = config.vault_bump)]
    pub vault: UncheckedAccount<'info>,
}

#[event]
pub struct Buy {
    pub mint: Pubkey,
    pub base_atoms: u64,
    pub price_mantissa: u32,
    pub price_exponent: i8,
    pub verdict: u8,
    pub reasons_hash: [u8; 32],
}

#[event]
pub struct Sell {
    pub mint: Pubkey,
    pub base_atoms: u64,
    pub price_mantissa: u32,
    pub price_exponent: i8,
}

#[event]
pub struct BuyRequested {
    pub mint: Pubkey,
    pub base_atoms: u64,
    pub price_mantissa: u32,
    pub price_exponent: i8,
    pub verdict: u8,
    pub reasons_hash: [u8; 32],
    pub expires_at: i64,
    pub nonce: u64,
}

#[event]
pub struct BuyApproved {
    pub mint: Pubkey,
    pub base_atoms: u64,
    pub price_mantissa: u32,
    pub price_exponent: i8,
    pub verdict: u8,
    pub nonce: u64,
}

#[event]
pub struct BuyCancelled {
    pub mint: Pubkey,
    pub nonce: u64,
}

/// `kill` et `unkill` partagent le même événement : `killed` dit dans quel état on est.
#[event]
pub struct KillSwitch {
    pub killed: bool,
}

#[event]
pub struct OracleChanged {
    pub oracle: Pubkey,
}

#[error_code]
pub enum G {
    #[msg("kill switch is active")]
    Killed,
    #[msg("order size is above the per-trade cap")]
    TooBig,
    #[msg("price exponent differs from the reference price")]
    BadExponent,
    #[msg("price is outside the price collar")]
    OutsideCollar,
    #[msg("no risk attestation before the buy")]
    NoAttestation,
    #[msg("attestation is malformed or points at another instruction")]
    BadAttestation,
    #[msg("attestation was signed by a key that is not the configured oracle")]
    WrongOracle,
    #[msg("attestation is for another mint")]
    AttestationMintMismatch,
    #[msg("attestation has expired")]
    AttestationExpired,
    #[msg("mint is flagged (red verdict): buying is forbidden")]
    TokenFlagged,
    #[msg("amber verdict: the owner must sign the buy")]
    NeedsOwnerApproval,
    #[msg("the mint authority is still active")]
    MintAuthorityActive,
    #[msg("the freeze authority is still active")]
    FreezeAuthorityActive,
    #[msg("account is not an SPL Token or Token-2022 mint")]
    NotATokenMint,
    #[msg("mint is not the base mint of this market")]
    MintMarketMismatch,
    #[msg("account is not a Manifest market")]
    NotAManifestMarket,
    #[msg("attestation was issued for another vault")]
    AttestationConfigMismatch,
    #[msg("daily budget exceeded")]
    DailyBudgetExceeded,
    #[msg("only an amber verdict can become a buy request")]
    NotAmberVerdict,
    #[msg("price or budget arithmetic overflowed")]
    PriceOverflow,
    #[msg("buy request belongs to another config")]
    WrongRequestConfig,
    #[msg("daily budget accounting overflowed")]
    BudgetOverflow,
    #[msg("buy request nonce overflowed")]
    NonceOverflow,
    #[msg("fund only accepts Manifest ClaimSeat and Deposit")]
    FundOpNotAllowed,
    #[msg("the approval window (10 minutes after the request) is closed")]
    ApprovalWindowClosed,
    #[msg("Token-2022 permanent delegate: the creator can take tokens from your wallet")]
    PermanentDelegate,
    #[msg("Token-2022 transfer hook: the creator's program can block your sells")]
    TransferHook,
    #[msg("Token-2022 non-transferable token: you could never sell it")]
    NonTransferable,
    #[msg("Token-2022 accounts are frozen by default")]
    DefaultFrozen,
    #[msg("Token-2022 transfer fee above 5%")]
    HighTransferFee,
}
