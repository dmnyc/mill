pub mod address;
pub mod codec;
pub mod hd;
pub mod tx;

use serde::Serialize;
use wasm_bindgen::prelude::*;

use crate::address::{
    address_hash_from_pubkey, blake3_domain, format_address_bech32m, format_legacy_address,
    parse_address_for_network, parse_address_with_network, Hash32, Network,
    ADDR_VERSION_SQISIGN_L1, PK_LEN, SIG_LEN,
};
use crate::hd::{
    derive_hd_keypair, generate_mnemonic_24, mnemonic_to_master_seed, parse_master_seed_hex,
    sign_message, validate_mnemonic as hd_validate_mnemonic, verify_signature,
};
use crate::tx::{build_and_sign_single_sig_tx, BuildAndSignTxRequest, Transaction};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DerivedAddressInfo {
    index: u32,
    chain: &'static str,
    network: &'static str,
    pubkey_hex: String,
    addr_hash_hex: String,
    address: String,
    legacy_address: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AddressValidationResult {
    valid: bool,
    network: Option<String>,
    version: Option<u8>,
    addr_hash_hex: Option<String>,
    is_legacy: bool,
    canonical_address: Option<String>,
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SignedMessageOutput {
    pubkey_hex: String,
    sig_hex: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DecodedTxSummary {
    txid: String,
    wtxid: String,
    is_coinbase: bool,
    coinbase_height: Option<u64>,
    inputs_count: usize,
    outputs_count: usize,
    auth_count: usize,
    size_bytes: usize,
}

fn to_js_err(msg: impl ToString) -> JsValue {
    JsValue::from_str(&msg.to_string())
}

#[wasm_bindgen]
pub fn wasm_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

/// Generate a fresh 24-word English BIP-39 mnemonic phrase.
#[wasm_bindgen]
pub fn generate_mnemonic() -> Result<String, JsValue> {
    generate_mnemonic_24().map_err(to_js_err)
}

/// Validate a 24-word English BIP-39 mnemonic phrase.
#[wasm_bindgen]
pub fn validate_mnemonic(phrase: &str) -> bool {
    hd_validate_mnemonic(phrase).is_ok()
}

/// Derive the 64-byte BIP-39 master seed (128 hex chars) from a 24-word mnemonic.
#[wasm_bindgen]
pub fn mnemonic_to_seed_hex(phrase: &str) -> Result<String, JsValue> {
    let seed = mnemonic_to_master_seed(phrase).map_err(to_js_err)?;
    Ok(hex::encode(&*seed))
}

/// Deterministically derive public key and Bech32m address at `scruple-hd-v1` index.
/// Immediately zeroizes the temporary SQIsign secret key.
#[wasm_bindgen]
pub fn derive_address_info(
    master_seed_hex: &str,
    index: u32,
    network: &str,
) -> Result<String, JsValue> {
    let net = Network::from_str_name(network).map_err(to_js_err)?;
    let seed = parse_master_seed_hex(master_seed_hex).map_err(to_js_err)?;
    let (pubkey, _sk) = derive_hd_keypair(&seed, index);
    let addr_hash = address_hash_from_pubkey(&pubkey);
    let address = format_address_bech32m(net, ADDR_VERSION_SQISIGN_L1, &addr_hash)
        .map_err(to_js_err)?;
    let legacy_address = format_legacy_address(ADDR_VERSION_SQISIGN_L1, &addr_hash);

    let info = DerivedAddressInfo {
        index,
        chain: if index % 2 == 0 { "receive" } else { "change" },
        network: net.as_str(),
        pubkey_hex: hex::encode(pubkey),
        addr_hash_hex: hex::encode(addr_hash),
        address,
        legacy_address,
    };

    serde_json::to_string(&info).map_err(to_js_err)
}

/// Format an existing 32-byte address hash as a network-scoped Bech32m address.
#[wasm_bindgen]
pub fn format_bech32m_address(
    network: &str,
    version: u8,
    addr_hash_hex: &str,
) -> Result<String, JsValue> {
    let net = Network::from_str_name(network).map_err(to_js_err)?;
    let raw = hex::decode(addr_hash_hex.trim()).map_err(to_js_err)?;
    let hash: Hash32 = raw
        .try_into()
        .map_err(|_| to_js_err("addr_hash_hex must be 32 bytes (64 hex chars)"))?;
    format_address_bech32m(net, version, &hash).map_err(to_js_err)
}

/// Validate a Scruple Bech32m (`xsl1...`, `txsl1...`, `dxsl1...`) or legacy hex address.
#[wasm_bindgen]
pub fn validate_address(address: &str, expected_network: Option<String>) -> Result<String, JsValue> {
    let result = match expected_network {
        Some(expected_raw) => match Network::from_str_name(&expected_raw) {
            Err(err) => AddressValidationResult {
                valid: false,
                network: None,
                version: None,
                addr_hash_hex: None,
                is_legacy: false,
                canonical_address: None,
                error: Some(err),
            },
            Ok(expected) => match parse_address_for_network(address, expected) {
                Ok((version, hash, is_legacy)) => AddressValidationResult {
                    valid: true,
                    network: Some(expected.as_str().to_string()),
                    version: Some(version),
                    addr_hash_hex: Some(hex::encode(hash)),
                    is_legacy,
                    canonical_address: format_address_bech32m(expected, version, &hash).ok(),
                    error: None,
                },
                Err(err) => AddressValidationResult {
                    valid: false,
                    network: None,
                    version: None,
                    addr_hash_hex: None,
                    is_legacy: false,
                    canonical_address: None,
                    error: Some(err),
                },
            },
        },
        None => match parse_address_with_network(address) {
            Ok((net_opt, version, hash)) => {
                let target_net = net_opt.unwrap_or(Network::Mainnet);
                AddressValidationResult {
                    valid: true,
                    network: net_opt.map(|n| n.as_str().to_string()),
                    version: Some(version),
                    addr_hash_hex: Some(hex::encode(hash)),
                    is_legacy: net_opt.is_none(),
                    canonical_address: format_address_bech32m(target_net, version, &hash).ok(),
                    error: None,
                }
            }
            Err(err) => AddressValidationResult {
                valid: false,
                network: None,
                version: None,
                addr_hash_hex: None,
                is_legacy: false,
                canonical_address: None,
                error: Some(err),
            },
        },
    };

    serde_json::to_string(&result).map_err(to_js_err)
}

const SIGNED_MESSAGE_DOMAIN: &[u8] = b"scruple-signed-message-v1";

/// `BLAKE3(SIGNED_MESSAGE_DOMAIN || msg)` — the only 32-byte value ever signed for page messages.
fn signed_message_digest(msg: &[u8]) -> Hash32 {
    blake3_domain(SIGNED_MESSAGE_DOMAIN, msg)
}

fn sign_signed_message_inner(
    master_seed_hex: &str,
    index: u32,
    msg_hex: &str,
) -> Result<SignedMessageOutput, String> {
    let seed = parse_master_seed_hex(master_seed_hex).map_err(|e| e.to_string())?;
    let msg = hex::decode(msg_hex.trim()).map_err(|e| e.to_string())?;
    let digest = signed_message_digest(&msg);
    let (pubkey, sk) = derive_hd_keypair(&seed, index);
    let sig = sign_message(&sk, &digest).map_err(|e| e.to_string())?;
    Ok(SignedMessageOutput {
        pubkey_hex: hex::encode(pubkey),
        sig_hex: hex::encode(sig),
    })
}

fn verify_signed_message_inner(
    pubkey_hex: &str,
    msg_hex: &str,
    sig_hex: &str,
) -> Result<bool, String> {
    let pk_vec = hex::decode(pubkey_hex.trim()).map_err(|e| e.to_string())?;
    let pk: [u8; PK_LEN] = pk_vec
        .try_into()
        .map_err(|_| "pubkey_hex must be 83 bytes".to_string())?;
    let sig_vec = hex::decode(sig_hex.trim()).map_err(|e| e.to_string())?;
    let sig: [u8; SIG_LEN] = sig_vec
        .try_into()
        .map_err(|_| "sig_hex must be 176 bytes".to_string())?;
    let msg = hex::decode(msg_hex.trim()).map_err(|e| e.to_string())?;
    let digest = signed_message_digest(&msg);
    Ok(verify_signature(&pk, &digest, &sig).is_ok())
}

/// Sign an arbitrary hex-encoded message using domain-separated BLAKE3 (`scruple-signed-message-v1`).
///
/// The SQIsign signature is computed over `blake3("scruple-signed-message-v1" || msg)` so a
/// user-approved message signature can never be replayed as a 32-byte transaction `sighash`.
/// Page-supplied bytes are never signed directly; there is no raw-message signing export.
#[wasm_bindgen]
pub fn sign_signed_message(
    master_seed_hex: &str,
    index: u32,
    msg_hex: &str,
) -> Result<String, JsValue> {
    let out = sign_signed_message_inner(master_seed_hex, index, msg_hex).map_err(to_js_err)?;
    serde_json::to_string(&out).map_err(to_js_err)
}

/// Verify a domain-separated `scruple-signed-message-v1` signature against an 83-byte pubkey
/// and the raw hex-encoded message bytes.
#[wasm_bindgen]
pub fn verify_signed_message(
    pubkey_hex: &str,
    msg_hex: &str,
    sig_hex: &str,
) -> Result<bool, JsValue> {
    verify_signed_message_inner(pubkey_hex, msg_hex, sig_hex).map_err(to_js_err)
}

/// Build, canonically sort, and SQIsign-sign a Scruple v1 UTXO transaction.
#[wasm_bindgen]
pub fn build_and_sign_tx(request_json: &str) -> Result<String, JsValue> {
    let req: BuildAndSignTxRequest = serde_json::from_str(request_json).map_err(to_js_err)?;
    let built = build_and_sign_single_sig_tx(req).map_err(to_js_err)?;
    serde_json::to_string(&built).map_err(to_js_err)
}

/// Decode a serialized Scruple transaction hex string and return structural summary + hashes.
#[wasm_bindgen]
pub fn decode_tx(raw_tx_hex: &str) -> Result<String, JsValue> {
    let raw = hex::decode(raw_tx_hex.trim()).map_err(to_js_err)?;
    let tx = Transaction::from_bytes(&raw).map_err(to_js_err)?;
    let summary = DecodedTxSummary {
        txid: hex::encode(tx.txid()),
        wtxid: hex::encode(tx.wtxid()),
        is_coinbase: tx.is_coinbase(),
        coinbase_height: tx.coinbase_height,
        inputs_count: tx.inputs.len(),
        outputs_count: tx.outputs.len(),
        auth_count: tx.auth.len(),
        size_bytes: raw.len(),
    };
    serde_json::to_string(&summary).map_err(to_js_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::hd::{derive_child_seed, derive_multisig_pubkey, generate_keypair_from_seed};
    use crate::tx::{SpendInputSpec, SpendOutputSpec};

    #[test]
    fn golden_vectors_match_scruple_sqisign_0_6_1() {
        // Exact pinned golden vectors from Scruple consensus (`sqisign-rs = "=0.6.1"` + `rand_chacha = "=0.3.1"`).
        let (pk_seed42, _) = generate_keypair_from_seed([0x42u8; 32]);
        assert_eq!(
            hex::encode(pk_seed42),
            "3efeddff16d4434f6093a6bc1bffae53bdb57bb71c20dfb673dfa2545053b2ecb504853439a680661aa50641441b2559dcf17639ae3574b1d0e77e604dab527a0d3d86bf99c4ed3b51b95ee55613874bb62d08"
        );

        let master = [0x11u8; 64];
        let (pk_hd0, _) = generate_keypair_from_seed(derive_child_seed(&master, 0));
        assert_eq!(
            hex::encode(pk_hd0),
            "f7510d52ac6a1a6593c2ddc5b898e8207e11aab65b0dc31826530e7a4e4b304b945a16a642d3d07d1189b93f1507ba97eb348f6a70f56e1b286185b002cd96ba04c190b35c17630e76a0923ec4f2bceff52f05"
        );

        let pk_ms12 = derive_multisig_pubkey(&master, 1, 2);
        assert_eq!(
            hex::encode(pk_ms12),
            "32e7d19b4d7edfe05b527f2e53238b3b4d1b664c46e116091e582b888e7261fb9a2e59608205a20a2e6004c1980e1bbce36472d990d0bba299c495a2dca593af1a191777deb15083027f1701aba27baae12d05"
        );
    }

    #[test]
    fn bech32m_roundtrip_and_network_isolation() {
        let hash = [0xab; 32];
        for net in [Network::Mainnet, Network::Testnet, Network::Devnet] {
            let addr = format_address_bech32m(net, ADDR_VERSION_SQISIGN_L1, &hash).unwrap();
            assert!(addr.starts_with(&format!("{}1p", net.hrp())));
            let (ver, parsed_hash, is_legacy) = parse_address_for_network(&addr, net).unwrap();
            assert_eq!(ver, ADDR_VERSION_SQISIGN_L1);
            assert_eq!(parsed_hash, hash);
            assert!(!is_legacy);
        }

        // Single-character typo must fail checksum.
        let mainnet = format_address_bech32m(Network::Mainnet, ADDR_VERSION_SQISIGN_L1, &hash).unwrap();
        let mut chars: Vec<char> = mainnet.chars().collect();
        let last = chars.len() - 1;
        chars[last] = if chars[last] == 'q' { 'p' } else { 'q' };
        let typo: String = chars.into_iter().collect();
        assert!(parse_address_for_network(&typo, Network::Mainnet).is_err());

        // Cross-network mismatch must fail.
        assert!(parse_address_for_network(&mainnet, Network::Testnet).is_err());
    }

    #[test]
    fn mnemonic_and_tx_build_sign_verify_roundtrip() {
        let phrase = generate_mnemonic_24().unwrap();
        assert_eq!(phrase.split_whitespace().count(), 24);
        assert!(hd_validate_mnemonic(&phrase).is_ok());

        let seed = mnemonic_to_master_seed(&phrase).unwrap();
        let (pk0, _) = derive_hd_keypair(&seed, 0);
        let addr_hash0 = address_hash_from_pubkey(&pk0);
        let (pk1, _) = derive_hd_keypair(&seed, 1);
        let change_addr =
            format_address_bech32m(Network::Mainnet, ADDR_VERSION_SQISIGN_L1, &address_hash_from_pubkey(&pk1))
                .unwrap();
        let recipient_addr =
            format_address_bech32m(Network::Mainnet, ADDR_VERSION_SQISIGN_L1, &[0x55; 32]).unwrap();

        let built = build_and_sign_single_sig_tx(BuildAndSignTxRequest {
            network: "mainnet".into(),
            master_seed_hex: hex::encode(&*seed),
            inputs: vec![SpendInputSpec {
                height: 100,
                tx_index: 0,
                out_index: 0,
                txid_hex: hex::encode([0x33; 32]),
                amount_grains: "100000000".into(),
                addr_hash_hex: hex::encode(addr_hash0),
                hd_index: 0,
                is_coinbase: false,
            }],
            outputs: vec![SpendOutputSpec {
                address: recipient_addr,
                amount_grains: "25000000".into(),
            }],
            change_address: change_addr,
            fee_rate_grains_per_byte: Some(2),
            explicit_fee_grains: None,
        })
        .unwrap();

        assert_eq!(built.inputs_count, 1);
        assert_eq!(built.outputs_count, 2);
        let raw = hex::decode(&built.raw_tx_hex).unwrap();
        assert_eq!(raw.len(), built.size_bytes);
        let decoded = Transaction::from_bytes(&raw).unwrap();
        assert_eq!(hex::encode(decoded.txid()), built.txid);
        assert_eq!(hex::encode(decoded.wtxid()), built.wtxid);
        assert_eq!(decoded.auth.len(), 1);
    }

    #[test]
    fn signed_message_is_domain_separated_from_tx_sighash() {
        let master = [0x22u8; 64];
        let (pk0, _) = derive_hd_keypair(&master, 0);
        let addr_hash0 = address_hash_from_pubkey(&pk0);
        let recipient_addr =
            format_address_bech32m(Network::Mainnet, ADDR_VERSION_SQISIGN_L1, &[0x55; 32]).unwrap();
        let change_addr =
            format_address_bech32m(Network::Mainnet, ADDR_VERSION_SQISIGN_L1, &addr_hash0)
                .unwrap();

        let built = build_and_sign_single_sig_tx(BuildAndSignTxRequest {
            network: "mainnet".into(),
            master_seed_hex: hex::encode(master),
            inputs: vec![SpendInputSpec {
                height: 100,
                tx_index: 0,
                out_index: 0,
                txid_hex: hex::encode([0x33; 32]),
                amount_grains: "100000000".into(),
                addr_hash_hex: hex::encode(addr_hash0),
                hd_index: 0,
                is_coinbase: false,
            }],
            outputs: vec![SpendOutputSpec {
                address: recipient_addr,
                amount_grains: "25000000".into(),
            }],
            change_address: change_addr,
            fee_rate_grains_per_byte: Some(2),
            explicit_fee_grains: None,
        })
        .unwrap();

        let sighash_bytes = hex::decode(&built.sighash).unwrap();
        let sighash_arr: [u8; 32] = sighash_bytes.as_slice().try_into().unwrap();

        // An attacker-chosen "message" equal to the transaction sighash, signed through the
        // real signed-message path.
        let signed = sign_signed_message_inner(&hex::encode(master), 0, &built.sighash).unwrap();
        assert_eq!(signed.pubkey_hex, hex::encode(pk0));
        let sig_vec = hex::decode(&signed.sig_hex).unwrap();
        let sig: [u8; SIG_LEN] = sig_vec.as_slice().try_into().unwrap();

        // Verifies as a signed message...
        assert!(verify_signed_message_inner(&signed.pubkey_hex, &built.sighash, &signed.sig_hex)
            .unwrap());
        // ...but is NOT a valid authorization of the transaction sighash itself.
        assert!(verify_signature(&pk0, &sighash_arr, &sig).is_err());
        // The digest that gets signed is never the sighash itself.
        assert_ne!(signed_message_digest(&sighash_bytes), sighash_arr);
    }

    #[test]
    fn signed_message_roundtrip_and_tamper_detection() {
        let seed_hex = hex::encode([0x22u8; 64]);
        let msg_hex = hex::encode(b"login challenge 42");
        let signed = sign_signed_message_inner(&seed_hex, 0, &msg_hex).unwrap();
        assert!(verify_signed_message_inner(&signed.pubkey_hex, &msg_hex, &signed.sig_hex).unwrap());
        let other_hex = hex::encode(b"login challenge 43");
        assert!(!verify_signed_message_inner(&signed.pubkey_hex, &other_hex, &signed.sig_hex)
            .unwrap());
    }
}
