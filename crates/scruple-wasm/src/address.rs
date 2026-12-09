use serde::{Deserialize, Serialize};

pub const PK_LEN: usize = 83;
pub const SIG_LEN: usize = 176;
pub const HASH_LEN: usize = 32;

pub const ADDR_VERSION_SQISIGN_L1: u8 = 1;
pub const ADDR_VERSION_MULTISIG_SQISIGN_L1: u8 = 2;
pub const MAX_MULTISIG_KEYS: usize = 15;

pub type Hash32 = [u8; HASH_LEN];

const BECH32M_CONST: u32 = 0x2bc8_30a3;
const BECH32_CHARSET: &[u8; 32] = b"qpzry9x8gf2tvdw0s3jn54khce6mua7l";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Network {
    Mainnet,
    Testnet,
    Devnet,
}

impl Network {
    pub fn from_str_name(raw: &str) -> Result<Self, String> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "mainnet" => Ok(Self::Mainnet),
            "testnet" => Ok(Self::Testnet),
            "devnet" => Ok(Self::Devnet),
            other => Err(format!(
                "unknown Scruple network {other:?} (expected 'mainnet', 'testnet', or 'devnet')"
            )),
        }
    }

    pub fn as_str(self) -> &'static str {
        match self {
            Self::Mainnet => "mainnet",
            Self::Testnet => "testnet",
            Self::Devnet => "devnet",
        }
    }

    pub fn hrp(self) -> &'static str {
        match self {
            Self::Mainnet => "xsl",
            Self::Testnet => "txsl",
            Self::Devnet => "dxsl",
        }
    }

    pub fn from_hrp(hrp: &str) -> Option<Self> {
        match hrp {
            "xsl" => Some(Self::Mainnet),
            "txsl" => Some(Self::Testnet),
            "dxsl" => Some(Self::Devnet),
            _ => None,
        }
    }
}

pub fn is_supported_addr_version(version: u8) -> bool {
    version == ADDR_VERSION_SQISIGN_L1 || version == ADDR_VERSION_MULTISIG_SQISIGN_L1
}

/// Domain-separated BLAKE3 hash.
pub fn blake3_domain(domain: &[u8], data: &[u8]) -> Hash32 {
    let mut hasher = blake3::Hasher::new();
    hasher.update(domain);
    hasher.update(data);
    *hasher.finalize().as_bytes()
}

/// Derive a 32-byte v1 Scruple address hash from an 83-byte SQIsign Level 1 public key.
pub fn address_hash_from_pubkey(pk_bytes: &[u8; PK_LEN]) -> Hash32 {
    blake3_domain(b"scruple-addr-v1", pk_bytes)
}

/// Derive a 32-byte v2 Scruple M-of-N multisig address hash from threshold and strictly sorted pubkeys.
pub fn multisig_address_hash(threshold: u8, pubkeys: &[[u8; PK_LEN]]) -> Result<Hash32, String> {
    if pubkeys.is_empty() || pubkeys.len() > MAX_MULTISIG_KEYS {
        return Err(format!(
            "multisig key count {} out of range 1..={MAX_MULTISIG_KEYS}",
            pubkeys.len()
        ));
    }
    if threshold == 0 || (threshold as usize) > pubkeys.len() {
        return Err(format!(
            "multisig threshold {threshold} out of range 1..={}",
            pubkeys.len()
        ));
    }
    for w in pubkeys.windows(2) {
        if w[0] >= w[1] {
            return Err("multisig pubkeys must be strictly sorted ascending without duplicates".into());
        }
    }
    let mut data = Vec::with_capacity(2 + pubkeys.len() * PK_LEN);
    data.push(threshold);
    data.push(pubkeys.len() as u8);
    for pk in pubkeys {
        data.extend_from_slice(pk);
    }
    Ok(blake3_domain(b"scruple-addr-v2", &data))
}

/// Legacy hex format (`xsl1:<64-hex>` or `xsl2:<64-hex>`).
pub fn format_legacy_address(version: u8, hash: &Hash32) -> String {
    format!("xsl{version}:{}", hex::encode(hash))
}

fn bech32_polymod(values: &[u8]) -> u32 {
    const GEN: [u32; 5] = [
        0x3b6a_57b2,
        0x2650_8e6d,
        0x1ea1_19fa,
        0x3d42_33dd,
        0x2a14_62b3,
    ];
    let mut chk: u32 = 1;
    for &v in values {
        let top = chk >> 25;
        chk = ((chk & 0x01ff_ffff) << 5) ^ u32::from(v);
        for (i, &g) in GEN.iter().enumerate() {
            if ((top >> i) & 1) != 0 {
                chk ^= g;
            }
        }
    }
    chk
}

fn bech32_hrp_expand(hrp: &str) -> Vec<u8> {
    let mut out = Vec::with_capacity(hrp.len() * 2 + 1);
    for b in hrp.bytes() {
        out.push(b >> 5);
    }
    out.push(0);
    for b in hrp.bytes() {
        out.push(b & 31);
    }
    out
}

fn bech32m_create_checksum(hrp: &str, data: &[u8]) -> [u8; 6] {
    let mut values = bech32_hrp_expand(hrp);
    values.extend_from_slice(data);
    values.extend_from_slice(&[0u8; 6]);
    let polymod = bech32_polymod(&values) ^ BECH32M_CONST;
    let mut checksum = [0u8; 6];
    for (i, slot) in checksum.iter_mut().enumerate() {
        *slot = ((polymod >> (5 * (5 - i))) & 31) as u8;
    }
    checksum
}

fn bech32m_verify_checksum(hrp: &str, data: &[u8]) -> bool {
    let mut values = bech32_hrp_expand(hrp);
    values.extend_from_slice(data);
    bech32_polymod(&values) == BECH32M_CONST
}

fn convert_bits(data: &[u8], from_bits: u32, to_bits: u32, pad: bool) -> Result<Vec<u8>, String> {
    let mut acc: u32 = 0;
    let mut bits: u32 = 0;
    let maxv: u32 = (1u32 << to_bits) - 1;
    let mut out = Vec::with_capacity((data.len() * from_bits as usize).div_ceil(to_bits as usize));
    for &val in data {
        let v = u32::from(val);
        if (v >> from_bits) != 0 {
            return Err("invalid base32 value".into());
        }
        acc = (acc << from_bits) | v;
        bits += from_bits;
        while bits >= to_bits {
            bits -= to_bits;
            out.push(((acc >> bits) & maxv) as u8);
        }
    }
    if pad {
        if bits > 0 {
            out.push(((acc << (to_bits - bits)) & maxv) as u8);
        }
    } else if bits >= from_bits || ((acc << (to_bits - bits)) & maxv) != 0 {
        return Err("non-zero padding in Bech32m address".into());
    }
    Ok(out)
}

/// Format a BIP-350 Bech32m Scruple address (`xsl1p...` mainnet v1, `xsl1z...` mainnet v2,
/// `txsl1...` testnet, `dxsl1...` devnet).
pub fn format_address_bech32m(network: Network, version: u8, hash: &Hash32) -> Result<String, String> {
    if !is_supported_addr_version(version) {
        return Err(format!("unsupported address version {version}"));
    }
    let hrp = network.hrp();
    let mut data = Vec::with_capacity(1 + 52);
    data.push(version & 31);
    let words = convert_bits(hash, 8, 5, true)?;
    data.extend_from_slice(&words);
    let checksum = bech32m_create_checksum(hrp, &data);

    let mut out = String::with_capacity(hrp.len() + 1 + data.len() + 6);
    out.push_str(hrp);
    out.push('1');
    for d in data.into_iter().chain(checksum) {
        out.push(BECH32_CHARSET[d as usize] as char);
    }
    Ok(out)
}

fn parse_bech32m_address(s: &str) -> Result<(Network, u8, Hash32), String> {
    let has_lower = s.bytes().any(|b| b.is_ascii_lowercase());
    let has_upper = s.bytes().any(|b| b.is_ascii_uppercase());
    if has_lower && has_upper {
        return Err("Bech32m address must not mix uppercase and lowercase characters".into());
    }
    if s.bytes().any(|b| !(33..=126).contains(&b)) {
        return Err("Bech32m address contains invalid ASCII characters".into());
    }
    let lower = s.to_ascii_lowercase();
    let sep = lower.rfind('1').ok_or_else(|| {
        "invalid address format (expected Bech32m xsl1.../txsl1.../dxsl1... or xsl1:<64-hex>)"
            .to_string()
    })?;
    let hrp = &lower[..sep];
    let data_part = &lower[sep + 1..];
    let network = Network::from_hrp(hrp).ok_or_else(|| {
        format!("unknown Scruple address prefix {hrp:?} (expected 'xsl', 'txsl', or 'dxsl')")
    })?;
    if data_part.len() < 7 {
        return Err("Bech32m address payload too short".into());
    }

    let mut values = Vec::with_capacity(data_part.len());
    for b in data_part.bytes() {
        let pos = BECH32_CHARSET
            .iter()
            .position(|&c| c == b)
            .ok_or_else(|| format!("invalid Bech32m character {:?}", b as char))?;
        values.push(pos as u8);
    }
    if !bech32m_verify_checksum(hrp, &values) {
        return Err("invalid Bech32m address checksum (possible typo)".into());
    }

    let payload = &values[..values.len() - 6];
    let version = payload[0];
    if !is_supported_addr_version(version) {
        return Err(format!("unsupported address version {version}"));
    }
    let decoded = convert_bits(&payload[1..], 5, 8, false)?;
    let hash: Hash32 = decoded
        .try_into()
        .map_err(|_| "Bech32m address hash must be exactly 32 bytes".to_string())?;
    Ok((network, version, hash))
}

fn parse_legacy_hex_address(s: &str) -> Result<(u8, Hash32), String> {
    let (prefix, hex_part) = s
        .split_once(':')
        .ok_or_else(|| "address must look like xsl1:<64-hex> or xsl2:<64-hex>".to_string())?;
    let ver_str = prefix
        .strip_prefix("xsl")
        .ok_or_else(|| "address prefix must start with 'xsl'".to_string())?;
    if ver_str.is_empty()
        || !ver_str.bytes().all(|b| b.is_ascii_digit())
        || (ver_str.len() > 1 && ver_str.starts_with('0'))
    {
        return Err("invalid address version number".to_string());
    }
    let version: u8 = ver_str
        .parse()
        .map_err(|_| "invalid address version number".to_string())?;
    if !is_supported_addr_version(version) {
        return Err(format!("unsupported address version {version}"));
    }
    if hex_part.len() != HASH_LEN * 2 {
        return Err("address hash must be 64 hex chars (32 bytes)".to_string());
    }
    let raw = hex::decode(hex_part).map_err(|e| format!("invalid hex in address: {e}"))?;
    let hash: Hash32 = raw
        .try_into()
        .map_err(|_| "address hash must be exactly 32 bytes".to_string())?;
    Ok((version, hash))
}

pub fn parse_address_with_network(s: &str) -> Result<(Option<Network>, u8, Hash32), String> {
    let trimmed = s.trim();
    if trimmed.contains(':') {
        let (ver, hash) = parse_legacy_hex_address(trimmed)?;
        Ok((None, ver, hash))
    } else {
        let (net, ver, hash) = parse_bech32m_address(trimmed)?;
        Ok((Some(net), ver, hash))
    }
}

pub fn parse_address_for_network(
    s: &str,
    expected: Network,
) -> Result<(u8, Hash32, bool), String> {
    let (net_opt, ver, hash) = parse_address_with_network(s)?;
    match net_opt {
        Some(net) if net != expected => Err(format!(
            "address network mismatch: address is for {} ({}1...), active network is {} ({}1...)",
            net.as_str(),
            net.hrp(),
            expected.as_str(),
            expected.hrp()
        )),
        Some(_) => Ok((ver, hash, false)),
        None => Ok((ver, hash, true)),
    }
}
