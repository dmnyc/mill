use bip39::{Language, Mnemonic};
use rand::rngs::OsRng;
use rand::RngCore;
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;
use sqisign_rs::{CompressedSignature, Level1, PublicKey, SigningKey};
use thiserror::Error;
use zeroize::{Zeroize, Zeroizing};

use crate::address::{PK_LEN, SIG_LEN};

const MAX_SIGN_ATTEMPTS: usize = 4;

#[derive(Debug, Error)]
pub enum HdCryptoError {
    #[error("invalid BIP-39 mnemonic: {0}")]
    InvalidMnemonic(String),
    #[error("invalid master seed length (expected 64 bytes)")]
    InvalidMasterSeed,
    #[error("invalid public key encoding")]
    InvalidPublicKey,
    #[error("invalid secret key encoding")]
    InvalidSecretKey,
    #[error("invalid signature encoding")]
    InvalidSignatureEncoding,
    #[error("signature verification failed")]
    VerificationFailed,
    #[error("SQIsign signing failed after retries")]
    SigningFailed,
}

/// Generate a fresh 24-word English BIP-39 mnemonic from 256 bits of CSPRNG entropy.
pub fn generate_mnemonic_24() -> Result<String, HdCryptoError> {
    let mut entropy = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(&mut *entropy);
    mnemonic_from_entropy_32(*entropy)
}

/// Construct a 24-word English BIP-39 mnemonic from an exact 32-byte entropy array.
pub fn mnemonic_from_entropy_32(mut entropy: [u8; 32]) -> Result<String, HdCryptoError> {
    let res = Mnemonic::from_entropy(&entropy);
    entropy.zeroize();
    let mnemonic = res.map_err(|e| HdCryptoError::InvalidMnemonic(e.to_string()))?;
    Ok(mnemonic.to_string())
}

/// Validate a 24-word English BIP-39 mnemonic phrase.
pub fn validate_mnemonic(phrase: &str) -> Result<(), HdCryptoError> {
    let mnemonic = Mnemonic::parse_in(Language::English, phrase.trim())
        .map_err(|e| HdCryptoError::InvalidMnemonic(e.to_string()))?;
    if mnemonic.word_count() != 24 {
        return Err(HdCryptoError::InvalidMnemonic(format!(
            "expected 24 words, got {}",
            mnemonic.word_count()
        )));
    }
    Ok(())
}

/// Derive the 64-byte BIP-39 master seed (empty passphrase, matching Scruple's wallet spec).
pub fn mnemonic_to_master_seed(phrase: &str) -> Result<Zeroizing<[u8; 64]>, HdCryptoError> {
    let mnemonic = Mnemonic::parse_in(Language::English, phrase.trim())
        .map_err(|e| HdCryptoError::InvalidMnemonic(e.to_string()))?;
    if mnemonic.word_count() != 24 {
        return Err(HdCryptoError::InvalidMnemonic(format!(
            "expected 24 words, got {}",
            mnemonic.word_count()
        )));
    }
    Ok(Zeroizing::new(mnemonic.to_seed("")))
}

/// Parse a 128-character hex master seed into a zeroizing 64-byte buffer.
pub fn parse_master_seed_hex(seed_hex: &str) -> Result<Zeroizing<[u8; 64]>, HdCryptoError> {
    let raw = Zeroizing::new(
        hex::decode(seed_hex.trim()).map_err(|_| HdCryptoError::InvalidMasterSeed)?,
    );
    if raw.len() != 64 {
        return Err(HdCryptoError::InvalidMasterSeed);
    }
    let mut seed = Zeroizing::new([0u8; 64]);
    seed.copy_from_slice(&raw);
    Ok(seed)
}

/// Derive a 32-byte child keygen seed from a 64-byte BIP-39 master seed and a
/// 32-bit derivation index using domain-separated BLAKE3 (`scruple-hd-v1`).
pub fn derive_child_seed(master_seed: &[u8; 64], index: u32) -> [u8; 32] {
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"scruple-hd-v1");
    hasher.update(master_seed);
    hasher.update(&index.to_le_bytes());
    *hasher.finalize().as_bytes()
}

/// Derive a 32-byte child keygen seed for multisig HD `(account, index)` (`scruple-ms-hd-v1`).
/// When `account == 0 && index == 0`, returns `derive_child_seed(master_seed, 0)`.
pub fn derive_multisig_child_seed(master_seed: &[u8; 64], account: u32, index: u32) -> [u8; 32] {
    if account == 0 && index == 0 {
        return derive_child_seed(master_seed, 0);
    }
    let mut hasher = blake3::Hasher::new();
    hasher.update(b"scruple-ms-hd-v1");
    hasher.update(master_seed);
    hasher.update(&account.to_le_bytes());
    hasher.update(&index.to_le_bytes());
    *hasher.finalize().as_bytes()
}

/// Deterministically derive a SQIsign Round-3 Level 1 keypair from a 32-byte seed
/// via `ChaCha20Rng::from_seed(seed)` (`rand_chacha = "=0.3.1"` + `sqisign-rs = "=0.6.1"`).
pub fn generate_keypair_from_seed(mut seed: [u8; 32]) -> ([u8; PK_LEN], Zeroizing<Vec<u8>>) {
    let mut rng = ChaCha20Rng::from_seed(seed);
    seed.zeroize();
    let (pk, sk): (PublicKey<Level1>, SigningKey<Level1>) = sqisign_rs::generate(&mut rng);
    let pk_arr: [u8; PK_LEN] = pk
        .to_bytes()
        .as_slice()
        .try_into()
        .expect("83-byte Level1 pubkey");
    (pk_arr, sk.to_bytes())
}

/// Derive the SQIsign Level 1 keypair at `scruple-hd-v1` index `index`.
pub fn derive_hd_keypair(master_seed: &[u8; 64], index: u32) -> ([u8; PK_LEN], Zeroizing<Vec<u8>>) {
    let child_seed = Zeroizing::new(derive_child_seed(master_seed, index));
    generate_keypair_from_seed(*child_seed)
}

/// Derive only the 83-byte public key for multisig HD `(account, index)`.
pub fn derive_multisig_pubkey(master_seed: &[u8; 64], account: u32, index: u32) -> [u8; PK_LEN] {
    let child_seed = Zeroizing::new(derive_multisig_child_seed(master_seed, account, index));
    let (pk, _sk) = generate_keypair_from_seed(*child_seed);
    pk
}

/// Sign `msg` with a serialized SQIsign Level 1 secret key, returning a 176-byte compressed sig.
pub fn sign_message(sk_bytes: &[u8], msg: &[u8]) -> Result<[u8; SIG_LEN], HdCryptoError> {
    let sk =
        SigningKey::<Level1>::from_bytes(sk_bytes).map_err(|_| HdCryptoError::InvalidSecretKey)?;
    let mut rng = OsRng;
    for _ in 0..MAX_SIGN_ATTEMPTS {
        if let Ok(sig) = sk.sign(msg, &mut rng) {
            let compressed = sig.compress();
            let bytes = compressed.to_bytes();
            if let Ok(arr) = <[u8; SIG_LEN]>::try_from(bytes.as_slice()) {
                return Ok(arr);
            }
        }
    }
    Err(HdCryptoError::SigningFailed)
}

/// Verify a 176-byte compressed SQIsign Level 1 signature against an 83-byte public key.
pub fn verify_signature(
    pk_bytes: &[u8; PK_LEN],
    msg: &[u8],
    sig_bytes: &[u8; SIG_LEN],
) -> Result<(), HdCryptoError> {
    let pk =
        PublicKey::<Level1>::from_bytes(pk_bytes).map_err(|_| HdCryptoError::InvalidPublicKey)?;
    let sig = CompressedSignature::<Level1>::from_bytes(sig_bytes)
        .map_err(|_| HdCryptoError::InvalidSignatureEncoding)?;
    pk.verify_compressed(msg, &sig)
        .map_err(|_| HdCryptoError::VerificationFailed)
}
