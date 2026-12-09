use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::address::{
    address_hash_from_pubkey, blake3_domain, multisig_address_hash, parse_address_for_network,
    Hash32, Network, ADDR_VERSION_MULTISIG_SQISIGN_L1, ADDR_VERSION_SQISIGN_L1, MAX_MULTISIG_KEYS,
    PK_LEN, SIG_LEN,
};
use crate::codec::{CodecError, CodecResult, Decoder, Encoder};
use crate::hd::{derive_hd_keypair, parse_master_seed_hex, sign_message, verify_signature};

pub const DUST_FLOOR: u64 = 5_000;
pub const MAX_TX_IO: usize = 1_024;
pub const MAX_STANDARD_TX_OUTPUTS: usize = 64;
pub const MAX_TX_SIZE: usize = 100_000;
pub const MIN_RELAY_FEE_PER_BYTE: u64 = 1;
pub const MIN_TX_AUTH_BYTES: usize = 1 + PK_LEN + SIG_LEN;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct OutPoint {
    pub height: u64,
    pub tx_index: u32,
    pub out_index: u32,
}

impl OutPoint {
    pub fn encode(&self, enc: &mut Encoder) {
        enc.write_varint(self.height);
        enc.write_varint(self.tx_index as u64);
        enc.write_varint(self.out_index as u64);
    }

    pub fn decode(dec: &mut Decoder<'_>) -> CodecResult<Self> {
        let height = dec.read_varint()?;
        let tx_index = dec.read_varint_usize(u32::MAX as usize)? as u32;
        let out_index = dec.read_varint_usize(u32::MAX as usize)? as u32;
        Ok(Self {
            height,
            tx_index,
            out_index,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Output {
    pub addr_version: u8,
    pub addr_hash: Hash32,
    pub amount: u64,
}

impl Output {
    pub fn new(addr_version: u8, addr_hash: Hash32, amount: u64) -> Self {
        Self {
            addr_version,
            addr_hash,
            amount,
        }
    }

    pub fn new_v1(addr_hash: Hash32, amount: u64) -> Self {
        Self::new(ADDR_VERSION_SQISIGN_L1, addr_hash, amount)
    }

    pub fn encode(&self, enc: &mut Encoder) {
        enc.write_u8(self.addr_version);
        enc.write_bytes(&self.addr_hash);
        enc.write_varint(self.amount);
    }

    pub fn decode(dec: &mut Decoder<'_>) -> CodecResult<Self> {
        let addr_version = dec.read_u8()?;
        let addr_hash = dec.read_array::<32>()?;
        let amount = dec.read_varint()?;
        Ok(Self {
            addr_version,
            addr_hash,
            amount,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
#[allow(clippy::large_enum_variant)]
pub enum TxAuth {
    SingleSig {
        pubkey: [u8; PK_LEN],
        sig: [u8; SIG_LEN],
    },
    Multisig {
        threshold: u8,
        pubkeys: Vec<[u8; PK_LEN]>,
        sigs: Vec<(u8, [u8; SIG_LEN])>,
    },
}

impl TxAuth {
    pub fn single_sig(pubkey: [u8; PK_LEN], sig: [u8; SIG_LEN]) -> Self {
        Self::SingleSig { pubkey, sig }
    }

    pub fn addr_hash(&self) -> Hash32 {
        match self {
            Self::SingleSig { pubkey, .. } => address_hash_from_pubkey(pubkey),
            Self::Multisig {
                threshold, pubkeys, ..
            } => multisig_address_hash(*threshold, pubkeys).unwrap_or([0u8; 32]),
        }
    }

    pub fn encode(&self, enc: &mut Encoder) {
        match self {
            Self::SingleSig { pubkey, sig } => {
                enc.write_u8(ADDR_VERSION_SQISIGN_L1);
                enc.write_bytes(pubkey);
                enc.write_bytes(sig);
            }
            Self::Multisig {
                threshold,
                pubkeys,
                sigs,
            } => {
                enc.write_u8(ADDR_VERSION_MULTISIG_SQISIGN_L1);
                enc.write_u8(*threshold);
                enc.write_u8(u8::try_from(pubkeys.len()).unwrap_or(u8::MAX));
                for pk in pubkeys {
                    enc.write_bytes(pk);
                }
                enc.write_u8(u8::try_from(sigs.len()).unwrap_or(u8::MAX));
                for (signer_idx, sig) in sigs {
                    enc.write_u8(*signer_idx);
                    enc.write_bytes(sig);
                }
            }
        }
    }

    pub fn decode(dec: &mut Decoder<'_>) -> CodecResult<Self> {
        let tag = dec.read_u8()?;
        match tag {
            ADDR_VERSION_SQISIGN_L1 => {
                let pubkey = dec.read_array::<PK_LEN>()?;
                let sig = dec.read_array::<SIG_LEN>()?;
                Ok(Self::SingleSig { pubkey, sig })
            }
            ADDR_VERSION_MULTISIG_SQISIGN_L1 => {
                let threshold = dec.read_u8()?;
                let n = dec.read_u8()?;
                if threshold == 0 {
                    return Err(CodecError::OutOfBounds(
                        "multisig threshold cannot be 0".into(),
                    ));
                }
                if n == 0 || (n as usize) > MAX_MULTISIG_KEYS {
                    return Err(CodecError::OutOfBounds(format!(
                        "multisig key count {n} out of range 1..={MAX_MULTISIG_KEYS}"
                    )));
                }
                if threshold > n {
                    return Err(CodecError::OutOfBounds(format!(
                        "multisig threshold {threshold} exceeds key count {n}"
                    )));
                }
                let min_needed = (n as usize) * PK_LEN + 1 + (threshold as usize) * (1 + SIG_LEN);
                if dec.remaining() < min_needed {
                    return Err(CodecError::UnexpectedEof);
                }
                let mut pubkeys = Vec::with_capacity(n as usize);
                for i in 0..(n as usize) {
                    let pk = dec.read_array::<PK_LEN>()?;
                    if i > 0 && pubkeys[i - 1] >= pk {
                        return Err(CodecError::OutOfBounds(
                            "multisig pubkeys must be strictly sorted ascending".into(),
                        ));
                    }
                    pubkeys.push(pk);
                }
                let m = dec.read_u8()?;
                if m != threshold {
                    return Err(CodecError::OutOfBounds(format!(
                        "multisig signature count {m} != threshold {threshold}"
                    )));
                }
                let mut sigs: Vec<(u8, [u8; SIG_LEN])> = Vec::with_capacity(m as usize);
                for i in 0..(m as usize) {
                    let signer_idx = dec.read_u8()?;
                    if signer_idx >= n {
                        return Err(CodecError::OutOfBounds(format!(
                            "multisig signer index {signer_idx} >= key count {n}"
                        )));
                    }
                    if i > 0 && sigs[i - 1].0 >= signer_idx {
                        return Err(CodecError::OutOfBounds(
                            "multisig signer indices must be strictly sorted ascending".into(),
                        ));
                    }
                    let sig = dec.read_array::<SIG_LEN>()?;
                    sigs.push((signer_idx, sig));
                }
                Ok(Self::Multisig {
                    threshold,
                    pubkeys,
                    sigs,
                })
            }
            _ => Err(CodecError::OutOfBounds(format!(
                "unsupported TxAuth tag {tag}"
            ))),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Utxo {
    pub txid: Hash32,
    pub output: Output,
    pub is_coinbase: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Transaction {
    pub coinbase_height: Option<u64>,
    pub inputs: Vec<OutPoint>,
    pub outputs: Vec<Output>,
    pub auth: Vec<TxAuth>,
}

impl Transaction {
    pub fn is_coinbase(&self) -> bool {
        self.coinbase_height.is_some()
    }

    pub fn encode_body(&self, enc: &mut Encoder) {
        match self.coinbase_height {
            Some(h) => {
                enc.write_u8(1);
                enc.write_varint(h);
            }
            None => {
                enc.write_u8(0);
                enc.write_varint(self.inputs.len() as u64);
                for inp in &self.inputs {
                    inp.encode(enc);
                }
            }
        }
        enc.write_varint(self.outputs.len() as u64);
        for out in &self.outputs {
            out.encode(enc);
        }
    }

    pub fn encode(&self, enc: &mut Encoder) {
        self.encode_body(enc);
        if !self.is_coinbase() {
            enc.write_varint(self.auth.len() as u64);
            for a in &self.auth {
                a.encode(enc);
            }
        }
    }

    pub fn to_bytes(&self) -> Vec<u8> {
        let mut enc = Encoder::with_capacity(320);
        self.encode(&mut enc);
        enc.into_bytes()
    }

    pub fn decode(dec: &mut Decoder<'_>) -> CodecResult<Self> {
        let flag = dec.read_u8()?;
        let (coinbase_height, inputs) = match flag {
            1 => {
                let h = dec.read_varint()?;
                (Some(h), Vec::new())
            }
            0 => {
                let in_len = dec.read_varint_usize(MAX_TX_IO)?;
                let mut inputs = Vec::with_capacity(in_len.min(dec.remaining() / 3));
                for _ in 0..in_len {
                    inputs.push(OutPoint::decode(dec)?);
                }
                (None, inputs)
            }
            _ => {
                return Err(CodecError::OutOfBounds(format!(
                    "invalid tx type flag {flag}"
                )))
            }
        };

        let out_len = dec.read_varint_usize(MAX_TX_IO)?;
        let mut outputs = Vec::with_capacity(out_len.min(dec.remaining() / 34));
        for _ in 0..out_len {
            outputs.push(Output::decode(dec)?);
        }

        let auth = if coinbase_height.is_some() {
            Vec::new()
        } else {
            let auth_len = dec.read_varint_usize(MAX_TX_IO)?;
            let mut auth = Vec::with_capacity(auth_len.min(dec.remaining() / MIN_TX_AUTH_BYTES));
            for _ in 0..auth_len {
                auth.push(TxAuth::decode(dec)?);
            }
            auth
        };

        Ok(Self {
            coinbase_height,
            inputs,
            outputs,
            auth,
        })
    }

    pub fn from_bytes(bytes: &[u8]) -> CodecResult<Self> {
        let mut dec = Decoder::new(bytes);
        let tx = Self::decode(&mut dec)?;
        dec.ensure_eof()?;
        Ok(tx)
    }

    pub fn txid(&self) -> Hash32 {
        let mut enc = Encoder::with_capacity(128);
        self.encode_body(&mut enc);
        blake3_domain(b"scruple-txid-v1", enc.as_slice())
    }

    pub fn wtxid(&self) -> Hash32 {
        let bytes = self.to_bytes();
        blake3_domain(b"scruple-wtxid-v1", &bytes)
    }

    pub fn sighash(&self, spent_utxos: &[Utxo]) -> Hash32 {
        assert_eq!(self.inputs.len(), spent_utxos.len());
        let mut enc = Encoder::with_capacity(64 + spent_utxos.len() * 48);
        enc.write_bytes(&self.txid());
        for u in spent_utxos {
            enc.write_bytes(&u.txid);
            u.output.encode(&mut enc);
        }
        blake3_domain(b"scruple-sighash-v1", enc.as_slice())
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpendInputSpec {
    pub height: u64,
    pub tx_index: u32,
    pub out_index: u32,
    pub txid_hex: String,
    pub amount_grains: String,
    pub addr_hash_hex: String,
    pub hd_index: u32,
    #[serde(default)]
    pub is_coinbase: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpendOutputSpec {
    pub address: String,
    pub amount_grains: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildAndSignTxRequest {
    pub network: String,
    pub master_seed_hex: String,
    pub inputs: Vec<SpendInputSpec>,
    pub outputs: Vec<SpendOutputSpec>,
    pub change_address: String,
    pub fee_rate_grains_per_byte: Option<u64>,
    pub explicit_fee_grains: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuiltSignedTx {
    pub txid: String,
    pub wtxid: String,
    pub sighash: String,
    pub raw_tx_hex: String,
    pub size_bytes: usize,
    pub fee_grains: String,
    pub change_grains: String,
    pub inputs_count: usize,
    pub outputs_count: usize,
}

fn parse_u64_grains(raw: &str, label: &str) -> Result<u64, String> {
    raw.trim()
        .parse::<u64>()
        .map_err(|_| format!("invalid {label} grains amount: {raw:?}"))
}

fn parse_hash32_hex(raw: &str, label: &str) -> Result<Hash32, String> {
    let bytes = hex::decode(raw.trim()).map_err(|e| format!("invalid {label} hex: {e}"))?;
    bytes
        .try_into()
        .map_err(|_| format!("{label} must be 32 bytes (64 hex chars)"))
}

fn estimate_signed_size(
    inputs: &[OutPoint],
    outputs: &[Output],
    unique_signer_count: usize,
) -> usize {
    let mut sorted_outputs = outputs.to_vec();
    sorted_outputs.sort();
    let preview = Transaction {
        coinbase_height: None,
        inputs: inputs.to_vec(),
        outputs: sorted_outputs,
        auth: Vec::new(),
    };
    let mut enc = Encoder::with_capacity(256);
    preview.encode_body(&mut enc);
    enc.write_varint(unique_signer_count as u64);
    enc.as_slice().len() + unique_signer_count * MIN_TX_AUTH_BYTES
}

/// Construct, canonically sort, compute exact fee/change, and SQIsign-sign a Scruple v1 transaction.
pub fn build_and_sign_single_sig_tx(req: BuildAndSignTxRequest) -> Result<BuiltSignedTx, String> {
    let network = Network::from_str_name(&req.network)?;
    let master_seed = parse_master_seed_hex(&req.master_seed_hex).map_err(|e| e.to_string())?;

    if req.inputs.is_empty() {
        return Err("transaction requires at least one input".into());
    }
    if req.inputs.len() > MAX_TX_IO {
        return Err(format!(
            "transaction input count {} exceeds MAX_TX_IO ({MAX_TX_IO})",
            req.inputs.len()
        ));
    }
    if req.outputs.is_empty() {
        return Err("transaction requires at least one recipient output".into());
    }

    let mut selected: Vec<(OutPoint, Utxo, u32)> = Vec::with_capacity(req.inputs.len());
    let mut total_in: u64 = 0;

    for inp in &req.inputs {
        let amount = parse_u64_grains(&inp.amount_grains, "input")?;
        if amount == 0 {
            return Err("input amount must be > 0".into());
        }
        total_in = total_in
            .checked_add(amount)
            .ok_or_else(|| "input total overflow".to_string())?;
        let txid = parse_hash32_hex(&inp.txid_hex, "input txid")?;
        let addr_hash = parse_hash32_hex(&inp.addr_hash_hex, "input addr_hash")?;
        let outpoint = OutPoint {
            height: inp.height,
            tx_index: inp.tx_index,
            out_index: inp.out_index,
        };
        let utxo = Utxo {
            txid,
            output: Output::new_v1(addr_hash, amount),
            is_coinbase: inp.is_coinbase,
        };
        selected.push((outpoint, utxo, inp.hd_index));
    }

    // Canonical ascending sort of inputs by OutPoint (required by consensus).
    selected.sort_by_key(|(op, _, _)| *op);
    for w in selected.windows(2) {
        if w[0].0 == w[1].0 {
            return Err("duplicate input outpoint in transaction".into());
        }
    }

    let mut recipient_outputs: Vec<Output> = Vec::with_capacity(req.outputs.len() + 1);
    let mut total_out: u64 = 0;
    for out in &req.outputs {
        let amount = parse_u64_grains(&out.amount_grains, "output")?;
        if amount < DUST_FLOOR {
            return Err(format!(
                "output amount {amount} grains is below standard dust floor ({DUST_FLOOR} grains)"
            ));
        }
        total_out = total_out
            .checked_add(amount)
            .ok_or_else(|| "output total overflow".to_string())?;
        let (ver, hash, _) = parse_address_for_network(&out.address, network)?;
        recipient_outputs.push(Output::new(ver, hash, amount));
    }

    let (change_ver, change_hash, _) = parse_address_for_network(&req.change_address, network)?;

    let inputs: Vec<OutPoint> = selected.iter().map(|(op, _, _)| *op).collect();
    let spent_utxos: Vec<Utxo> = selected.iter().map(|(_, u, _)| u.clone()).collect();

    // Deduplicate unique signers keyed by addr_hash (canonical ascending BTreeMap order).
    let mut signer_indices: BTreeMap<Hash32, u32> = BTreeMap::new();
    for (_, u, hd_index) in &selected {
        signer_indices.entry(u.output.addr_hash).or_insert(*hd_index);
    }

    // Compute fee & change cleanly.
    let fee_rate = req
        .fee_rate_grains_per_byte
        .unwrap_or(MIN_RELAY_FEE_PER_BYTE)
        .max(MIN_RELAY_FEE_PER_BYTE);

    let (final_outputs, final_fee, change_amount) = if let Some(explicit_fee_str) = &req.explicit_fee_grains {
        let fee = parse_u64_grains(explicit_fee_str, "explicit fee")?;
        let required = total_out
            .checked_add(fee)
            .ok_or_else(|| "output + fee overflow".to_string())?;
        if total_in < required {
            return Err(format!(
                "insufficient funds: inputs {total_in} < outputs + fee {required}"
            ));
        }
        let rem = total_in - required;
        let mut outs = recipient_outputs;
        let (chg, actual_fee) = if rem >= DUST_FLOOR {
            outs.push(Output::new(change_ver, change_hash, rem));
            (rem, fee)
        } else {
            (0u64, fee.saturating_add(rem))
        };
        let min_fee = (estimate_signed_size(&inputs, &outs, signer_indices.len()) as u64)
            .saturating_mul(MIN_RELAY_FEE_PER_BYTE);
        if actual_fee < min_fee {
            return Err(format!(
                "explicit fee {actual_fee} grains is below minimum relay fee ({min_fee} grains)"
            ));
        }
        (outs, actual_fee, chg)
    } else {
        // First estimate with change output included; drop change if below DUST_FLOOR.
        let mut with_change = recipient_outputs.clone();
        with_change.push(Output::new(change_ver, change_hash, DUST_FLOOR));
        let size_with_change = estimate_signed_size(&inputs, &with_change, signer_indices.len());
        let fee_with_change = (size_with_change as u64)
            .checked_mul(fee_rate)
            .ok_or_else(|| "fee overflow".to_string())?;

        if total_in >= total_out.saturating_add(fee_with_change).saturating_add(DUST_FLOOR) {
            let change = total_in - total_out - fee_with_change;
            let mut outs = recipient_outputs;
            outs.push(Output::new(change_ver, change_hash, change));
            // Re-verify exact varint length with actual change amount.
            let exact_size = estimate_signed_size(&inputs, &outs, signer_indices.len());
            let exact_fee = (exact_size as u64).saturating_mul(fee_rate);
            if total_in >= total_out.saturating_add(exact_fee).saturating_add(DUST_FLOOR) {
                let adj_change = total_in - total_out - exact_fee;
                outs.pop();
                outs.push(Output::new(change_ver, change_hash, adj_change));
                (outs, exact_fee, adj_change)
            } else {
                let rem = total_in
                    .checked_sub(total_out)
                    .ok_or_else(|| "insufficient funds for outputs".to_string())?;
                outs.pop();
                (outs, rem, 0u64)
            }
        } else {
            let size_no_change =
                estimate_signed_size(&inputs, &recipient_outputs, signer_indices.len());
            let min_fee = (size_no_change as u64)
                .checked_mul(fee_rate)
                .ok_or_else(|| "fee overflow".to_string())?;
            let required = total_out
                .checked_add(min_fee)
                .ok_or_else(|| "output + fee overflow".to_string())?;
            if total_in < required {
                return Err(format!(
                    "insufficient funds: inputs {total_in} < outputs + fee {required}"
                ));
            }
            let actual_fee = total_in - total_out;
            (recipient_outputs, actual_fee, 0u64)
        }
    };

    if final_outputs.len() > MAX_STANDARD_TX_OUTPUTS {
        return Err(format!(
            "output count {} exceeds standard limit ({MAX_STANDARD_TX_OUTPUTS})",
            final_outputs.len()
        ));
    }

    let mut outputs = final_outputs;
    // Canonical ascending sort of outputs (prevents change-position fingerprinting).
    outputs.sort();

    let mut tx = Transaction {
        coinbase_height: None,
        inputs,
        outputs,
        auth: Vec::new(),
    };
    let sighash = tx.sighash(&spent_utxos);

    let mut auth = Vec::with_capacity(signer_indices.len());
    for (expected_hash, hd_index) in signer_indices {
        let (pubkey, sk) = derive_hd_keypair(&master_seed, hd_index);
        let derived_hash = address_hash_from_pubkey(&pubkey);
        if derived_hash != expected_hash {
            return Err(format!(
                "derived key at scruple-hd-v1 index {hd_index} does not match input addr_hash"
            ));
        }
        let sig = sign_message(&sk, &sighash).map_err(|e| e.to_string())?;
        verify_signature(&pubkey, &sighash, &sig).map_err(|e| e.to_string())?;
        auth.push(TxAuth::single_sig(pubkey, sig));
    }
    tx.auth = auth;

    let raw_bytes = tx.to_bytes();
    if raw_bytes.len() > MAX_TX_SIZE {
        return Err(format!(
            "signed transaction size {} exceeds MAX_TX_SIZE ({MAX_TX_SIZE})",
            raw_bytes.len()
        ));
    }

    Ok(BuiltSignedTx {
        txid: hex::encode(tx.txid()),
        wtxid: hex::encode(tx.wtxid()),
        sighash: hex::encode(sighash),
        raw_tx_hex: hex::encode(&raw_bytes),
        size_bytes: raw_bytes.len(),
        fee_grains: final_fee.to_string(),
        change_grains: change_amount.to_string(),
        inputs_count: tx.inputs.len(),
        outputs_count: tx.outputs.len(),
    })
}
