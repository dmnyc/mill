import { __export, CryptoError, AttestationError, InvalidAddressError } from './chunk-XNGC5ALW.js';

// src/wasm/pkg/scruple_sdk_wasm.js
var scruple_sdk_wasm_exports = {};
__export(scruple_sdk_wasm_exports, {
  address_hash_from_pubkey_hex: () => address_hash_from_pubkey_hex,
  blake3_domain_hash_hex: () => blake3_domain_hash_hex,
  blake3_hash_hex: () => blake3_hash_hex,
  build_and_sign_rbf_bump: () => build_and_sign_rbf_bump,
  build_and_sign_tx: () => build_and_sign_tx,
  decode_tx: () => decode_tx,
  decode_tx_bump: () => decode_tx_bump,
  decrypt_encrypted_wallet_envelope_js: () => decrypt_encrypted_wallet_envelope_js,
  default: () => __wbg_init,
  derive_hd_key: () => derive_hd_key,
  derive_hd_keys_batch: () => derive_hd_keys_batch,
  derive_multisig_hd_key: () => derive_multisig_hd_key,
  ecash_compute_context_secret_js: () => ecash_compute_context_secret_js,
  ecash_compute_federation_id_js: () => ecash_compute_federation_id_js,
  ecash_compute_htlc_digest_js: () => ecash_compute_htlc_digest_js,
  ecash_compute_note_primitives: () => ecash_compute_note_primitives,
  ecash_decode_lock_descriptor: () => ecash_decode_lock_descriptor,
  ecash_decode_token: () => ecash_decode_token,
  ecash_decrypt_recovery_hint: () => ecash_decrypt_recovery_hint,
  ecash_derive_mint_claim_keypair: () => ecash_derive_mint_claim_keypair,
  ecash_derive_note_secret: () => ecash_derive_note_secret,
  ecash_derive_user_lock_keypair: () => ecash_derive_user_lock_keypair,
  ecash_encode_lock_descriptor: () => ecash_encode_lock_descriptor,
  ecash_encode_token: () => ecash_encode_token,
  ecash_encrypt_recovery_hint: () => ecash_encrypt_recovery_hint,
  ecash_epoch_attestation_digest_js: () => ecash_epoch_attestation_digest_js,
  ecash_mint_quote_attestation_digest_js: () => ecash_mint_quote_attestation_digest_js,
  ecash_prepare_and_prove_melt: () => ecash_prepare_and_prove_melt,
  ecash_prepare_and_prove_swap: () => ecash_prepare_and_prove_swap,
  ecash_sign_mint_claim: () => ecash_sign_mint_claim,
  ecash_verify_and_extract_subtree_path: () => ecash_verify_and_extract_subtree_path,
  ecash_verify_federation_info: () => ecash_verify_federation_info,
  ecash_verify_merkle_path: () => ecash_verify_merkle_path,
  ecash_verify_merkle_root: () => ecash_verify_merkle_root,
  ecash_verify_mint_quote: () => ecash_verify_mint_quote,
  ecash_verify_mint_response: () => ecash_verify_mint_response,
  ecash_verify_stark_proof: () => ecash_verify_stark_proof,
  ecash_verify_swap_response: () => ecash_verify_swap_response,
  encrypt_wallet_envelope_js: () => encrypt_wallet_envelope_js,
  entropy_to_mnemonic: () => entropy_to_mnemonic,
  format_address_bech32m_js: () => format_address_bech32m_js,
  format_address_legacy_js: () => format_address_legacy_js,
  generate_mnemonic: () => generate_mnemonic,
  initSync: () => initSync,
  mldsa65_keygen_js: () => mldsa65_keygen_js,
  mldsa65_sign_bft_js: () => mldsa65_sign_bft_js,
  mldsa65_verify_bft_js: () => mldsa65_verify_bft_js,
  mnemonic_to_seed: () => mnemonic_to_seed,
  multisig_address_hash_hex: () => multisig_address_hash_hex,
  parse_address_js: () => parse_address_js,
  parse_legacy_address_js: () => parse_legacy_address_js,
  parse_plaintext_wallet_envelope_js: () => parse_plaintext_wallet_envelope_js,
  sqisign_sign_hex: () => sqisign_sign_hex,
  sqisign_verify_hex: () => sqisign_verify_hex,
  validate_mnemonic: () => validate_mnemonic,
  verify_tx_signatures: () => verify_tx_signatures
});
function address_hash_from_pubkey_hex(pubkey_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(pubkey_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.address_hash_from_pubkey_hex(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function blake3_domain_hash_hex(domain, data_hex) {
  let deferred4_0;
  let deferred4_1;
  try {
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(domain, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(data_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.blake3_domain_hash_hex(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function blake3_hash_hex(data_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(data_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.blake3_hash_hex(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function build_and_sign_rbf_bump(request_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(request_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.build_and_sign_rbf_bump(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function build_and_sign_tx(request_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(request_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.build_and_sign_tx(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function decode_tx(tx_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(tx_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.decode_tx(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function decode_tx_bump(bump_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(bump_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.decode_tx_bump(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function decrypt_encrypted_wallet_envelope_js(envelope_json, passphrase, expected_storage_context) {
  let deferred5_0;
  let deferred5_1;
  try {
    let ptr0, len0, ptr1, len1, ptr2, len2;
    try {
      ptr0 = passStringToWasm0(envelope_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(passphrase, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = isLikeNone(expected_storage_context) ? 0 : passStringToWasm0(expected_storage_context, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.decrypt_encrypted_wallet_envelope_js(ptr0, len0, ptr1, len1, ptr2, len2);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function derive_hd_key(master_seed_hex, index) {
  let deferred4_0;
  let deferred4_1;
  try {
    const val2 = +index;
    const ptr0 = passStringToWasm0(master_seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.derive_hd_key(ptr0, len0, val2);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function derive_hd_keys_batch(master_seed_hex, indices_json) {
  let deferred4_0;
  let deferred4_1;
  try {
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(master_seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(indices_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.derive_hd_keys_batch(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function derive_multisig_hd_key(master_seed_hex, account, index) {
  let deferred5_0;
  let deferred5_1;
  try {
    const val2 = +account;
    const val3 = +index;
    const ptr0 = passStringToWasm0(master_seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.derive_multisig_hd_key(ptr0, len0, val2, val3);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function ecash_compute_context_secret_js(context_hash_hex, note_index, salt_hex) {
  let deferred5_0;
  let deferred5_1;
  try {
    const val3 = +note_index;
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(context_hash_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(salt_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_compute_context_secret_js(ptr0, len0, val3, ptr1, len1);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function ecash_compute_federation_id_js(info_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_compute_federation_id_js(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_compute_htlc_digest_js(preimage_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(preimage_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_compute_htlc_digest_js(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_compute_note_primitives(fed_id_hex, tree_id, amount_str, lock_hash_hex, secret_hex) {
  let deferred7_0;
  let deferred7_1;
  try {
    const val5 = +tree_id;
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3;
    try {
      ptr0 = passStringToWasm0(fed_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(amount_str, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = passStringToWasm0(lock_hash_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
      ptr3 = passStringToWasm0(secret_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len3 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr3) {
        wasm.__wbindgen_free(ptr3, len3 * 1, 1);
      }
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_compute_note_primitives(ptr0, len0, val5, ptr1, len1, ptr2, len2, ptr3, len3);
    var ptr6 = ret[0];
    var len6 = ret[1];
    if (ret[3]) {
      ptr6 = 0;
      len6 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred7_0 = ptr6;
    deferred7_1 = len6;
    return getStringFromWasm0(ptr6, len6);
  } finally {
    wasm.__wbindgen_free(deferred7_0, deferred7_1, 1);
  }
}
function ecash_decode_lock_descriptor(lock_desc_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(lock_desc_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_decode_lock_descriptor(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_decode_token(token_str) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(token_str, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_decode_token(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_decrypt_recovery_hint(secret_hex, ciphertext_hex) {
  let deferred4_0;
  let deferred4_1;
  try {
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(secret_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(ciphertext_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_decrypt_recovery_hint(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function ecash_derive_mint_claim_keypair(master_seed_hex, fed_id_hex, index) {
  let deferred5_0;
  let deferred5_1;
  try {
    const val3 = +index;
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(master_seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(fed_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_derive_mint_claim_keypair(ptr0, len0, ptr1, len1, val3);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function ecash_derive_note_secret(master_seed_hex, fed_id_hex, tree_id, counter) {
  let deferred6_0;
  let deferred6_1;
  try {
    const val3 = +tree_id;
    const val4 = +counter;
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(master_seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(fed_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_derive_note_secret(ptr0, len0, ptr1, len1, val3, val4);
    var ptr5 = ret[0];
    var len5 = ret[1];
    if (ret[3]) {
      ptr5 = 0;
      len5 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred6_0 = ptr5;
    deferred6_1 = len5;
    return getStringFromWasm0(ptr5, len5);
  } finally {
    wasm.__wbindgen_free(deferred6_0, deferred6_1, 1);
  }
}
function ecash_derive_user_lock_keypair(master_seed_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(master_seed_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_derive_user_lock_keypair(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_encode_lock_descriptor(lock_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(lock_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_encode_lock_descriptor(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_encode_token(token_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(token_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_encode_token(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_encrypt_recovery_hint(secret_hex, amount_str, lock_hash_hex) {
  let deferred5_0;
  let deferred5_1;
  try {
    let ptr0, len0, ptr1, len1, ptr2, len2;
    try {
      ptr0 = passStringToWasm0(secret_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(amount_str, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = passStringToWasm0(lock_hash_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_encrypt_recovery_hint(ptr0, len0, ptr1, len1, ptr2, len2);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function ecash_epoch_attestation_digest_js(fed_id_hex, epoch_id, epoch_timestamp, tree_id, leaf_count, anchor_root_hex) {
  let deferred8_0;
  let deferred8_1;
  try {
    const val5 = +tree_id;
    const val6 = +leaf_count;
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3;
    try {
      ptr0 = passStringToWasm0(fed_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(epoch_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = passStringToWasm0(epoch_timestamp, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
      ptr3 = passStringToWasm0(anchor_root_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len3 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr3) {
        wasm.__wbindgen_free(ptr3, len3 * 1, 1);
      }
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_epoch_attestation_digest_js(ptr0, len0, ptr1, len1, ptr2, len2, val5, val6, ptr3, len3);
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}
function ecash_mint_quote_attestation_digest_js(fed_id_hex, quote_id, address, amount_grains, expiry_unix, claim_pubkey_hex) {
  let deferred8_0;
  let deferred8_1;
  try {
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4, ptr5, len5;
    try {
      ptr0 = passStringToWasm0(fed_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(quote_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = passStringToWasm0(address, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
      ptr3 = passStringToWasm0(amount_grains, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len3 = WASM_VECTOR_LEN;
      ptr4 = passStringToWasm0(expiry_unix, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len4 = WASM_VECTOR_LEN;
      ptr5 = isLikeNone(claim_pubkey_hex) ? 0 : passStringToWasm0(claim_pubkey_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len5 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr5) {
        wasm.__wbindgen_free(ptr5, len5 * 1, 1);
      }
      if (ptr4) {
        wasm.__wbindgen_free(ptr4, len4 * 1, 1);
      }
      if (ptr3) {
        wasm.__wbindgen_free(ptr3, len3 * 1, 1);
      }
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_mint_quote_attestation_digest_js(ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4, ptr5, len5);
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}
function ecash_prepare_and_prove_melt(request_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(request_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_prepare_and_prove_melt(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_prepare_and_prove_swap(request_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(request_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.ecash_prepare_and_prove_swap(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function ecash_sign_mint_claim(secret_key_hex, fed_id_hex, quote_id, tree_id, credited_grains, outputs_json) {
  let deferred8_0;
  let deferred8_1;
  try {
    const val6 = +tree_id;
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4;
    try {
      ptr0 = passStringToWasm0(secret_key_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(fed_id_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = passStringToWasm0(quote_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
      ptr3 = passStringToWasm0(credited_grains, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len3 = WASM_VECTOR_LEN;
      ptr4 = passStringToWasm0(outputs_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len4 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr4) {
        wasm.__wbindgen_free(ptr4, len4 * 1, 1);
      }
      if (ptr3) {
        wasm.__wbindgen_free(ptr3, len3 * 1, 1);
      }
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_sign_mint_claim(ptr0, len0, ptr1, len1, ptr2, len2, val6, ptr3, len3, ptr4, len4);
    var ptr7 = ret[0];
    var len7 = ret[1];
    if (ret[3]) {
      ptr7 = 0;
      len7 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred8_0 = ptr7;
    deferred8_1 = len7;
    return getStringFromWasm0(ptr7, len7);
  } finally {
    wasm.__wbindgen_free(deferred8_0, deferred8_1, 1);
  }
}
function ecash_verify_and_extract_subtree_path(info_json, subtree_json, attested_root_json, leaf_index, expected_cm_hex, min_epoch_id, min_epoch_timestamp) {
  let deferred9_0;
  let deferred9_1;
  try {
    const val7 = +leaf_index;
    let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4, ptr5, len5;
    try {
      ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(subtree_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = passStringToWasm0(attested_root_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
      ptr3 = passStringToWasm0(expected_cm_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len3 = WASM_VECTOR_LEN;
      ptr4 = isLikeNone(min_epoch_id) ? 0 : passStringToWasm0(min_epoch_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len4 = WASM_VECTOR_LEN;
      ptr5 = isLikeNone(min_epoch_timestamp) ? 0 : passStringToWasm0(min_epoch_timestamp, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len5 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr5) {
        wasm.__wbindgen_free(ptr5, len5 * 1, 1);
      }
      if (ptr4) {
        wasm.__wbindgen_free(ptr4, len4 * 1, 1);
      }
      if (ptr3) {
        wasm.__wbindgen_free(ptr3, len3 * 1, 1);
      }
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.ecash_verify_and_extract_subtree_path(ptr0, len0, ptr1, len1, ptr2, len2, val7, ptr3, len3, ptr4, len4, ptr5, len5);
    var ptr8 = ret[0];
    var len8 = ret[1];
    if (ret[3]) {
      ptr8 = 0;
      len8 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred9_0 = ptr8;
    deferred9_1 = len8;
    return getStringFromWasm0(ptr8, len8);
  } finally {
    wasm.__wbindgen_free(deferred9_0, deferred9_1, 1);
  }
}
function ecash_verify_federation_info(info_json) {
  const ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.ecash_verify_federation_info(ptr0, len0);
  if (ret[1]) {
    throw takeFromExternrefTable0(ret[0]);
  }
}
function ecash_verify_merkle_path(siblings_json, cm_hex, leaf_index, anchor_root_hex) {
  const val4 = +leaf_index;
  let ptr0, len0, ptr1, len1, ptr2, len2;
  try {
    ptr0 = passStringToWasm0(siblings_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(cm_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
    ptr2 = passStringToWasm0(anchor_root_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len2 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr2) {
      wasm.__wbindgen_free(ptr2, len2 * 1, 1);
    }
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.ecash_verify_merkle_path(ptr0, len0, ptr1, len1, val4, ptr2, len2);
  if (ret[2]) {
    throw takeFromExternrefTable0(ret[1]);
  }
  return ret[0] !== 0;
}
function ecash_verify_merkle_root(info_json, root_json, min_epoch_id, min_epoch_timestamp) {
  let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3;
  try {
    ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(root_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
    ptr2 = isLikeNone(min_epoch_id) ? 0 : passStringToWasm0(min_epoch_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len2 = WASM_VECTOR_LEN;
    ptr3 = isLikeNone(min_epoch_timestamp) ? 0 : passStringToWasm0(min_epoch_timestamp, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len3 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr3) {
      wasm.__wbindgen_free(ptr3, len3 * 1, 1);
    }
    if (ptr2) {
      wasm.__wbindgen_free(ptr2, len2 * 1, 1);
    }
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.ecash_verify_merkle_root(ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3);
  if (ret[1]) {
    throw takeFromExternrefTable0(ret[0]);
  }
}
function ecash_verify_mint_quote(info_json, quote_json) {
  let ptr0, len0, ptr1, len1;
  try {
    ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(quote_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.ecash_verify_mint_quote(ptr0, len0, ptr1, len1);
  if (ret[1]) {
    throw takeFromExternrefTable0(ret[0]);
  }
}
function ecash_verify_mint_response(info_json, resp_json, expected_leaf_count, expected_quote_id, expected_tree_id, min_epoch_id, min_epoch_timestamp) {
  const val6 = +expected_leaf_count;
  const val7 = +(isLikeNone(expected_tree_id) ? Number.MAX_SAFE_INTEGER : expected_tree_id >>> 0);
  let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4;
  try {
    ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(resp_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
    ptr2 = isLikeNone(expected_quote_id) ? 0 : passStringToWasm0(expected_quote_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len2 = WASM_VECTOR_LEN;
    ptr3 = isLikeNone(min_epoch_id) ? 0 : passStringToWasm0(min_epoch_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len3 = WASM_VECTOR_LEN;
    ptr4 = isLikeNone(min_epoch_timestamp) ? 0 : passStringToWasm0(min_epoch_timestamp, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len4 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr4) {
      wasm.__wbindgen_free(ptr4, len4 * 1, 1);
    }
    if (ptr3) {
      wasm.__wbindgen_free(ptr3, len3 * 1, 1);
    }
    if (ptr2) {
      wasm.__wbindgen_free(ptr2, len2 * 1, 1);
    }
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.ecash_verify_mint_response(ptr0, len0, ptr1, len1, val6, ptr2, len2, val7, ptr3, len3, ptr4, len4);
  if (ret[1]) {
    throw takeFromExternrefTable0(ret[0]);
  }
}
function ecash_verify_stark_proof(public_inputs_json, stark_proof_b64) {
  let ptr0, len0, ptr1, len1;
  try {
    ptr0 = passStringToWasm0(public_inputs_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(stark_proof_b64, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.ecash_verify_stark_proof(ptr0, len0, ptr1, len1);
  if (ret[2]) {
    throw takeFromExternrefTable0(ret[1]);
  }
  return ret[0] !== 0;
}
function ecash_verify_swap_response(info_json, resp_json, expected_leaf_count, expected_request_id, expected_out_tree_id, min_epoch_id, min_epoch_timestamp) {
  const val6 = +expected_leaf_count;
  const val7 = +expected_out_tree_id;
  let ptr0, len0, ptr1, len1, ptr2, len2, ptr3, len3, ptr4, len4;
  try {
    ptr0 = passStringToWasm0(info_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(resp_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
    ptr2 = passStringToWasm0(expected_request_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len2 = WASM_VECTOR_LEN;
    ptr3 = isLikeNone(min_epoch_id) ? 0 : passStringToWasm0(min_epoch_id, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len3 = WASM_VECTOR_LEN;
    ptr4 = isLikeNone(min_epoch_timestamp) ? 0 : passStringToWasm0(min_epoch_timestamp, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len4 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr4) {
      wasm.__wbindgen_free(ptr4, len4 * 1, 1);
    }
    if (ptr3) {
      wasm.__wbindgen_free(ptr3, len3 * 1, 1);
    }
    if (ptr2) {
      wasm.__wbindgen_free(ptr2, len2 * 1, 1);
    }
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.ecash_verify_swap_response(ptr0, len0, ptr1, len1, val6, ptr2, len2, val7, ptr3, len3, ptr4, len4);
  if (ret[1]) {
    throw takeFromExternrefTable0(ret[0]);
  }
}
function encrypt_wallet_envelope_js(wallet_json, passphrase, storage_context) {
  let deferred5_0;
  let deferred5_1;
  try {
    let ptr0, len0, ptr1, len1, ptr2, len2;
    try {
      ptr0 = passStringToWasm0(wallet_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(passphrase, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
      ptr2 = isLikeNone(storage_context) ? 0 : passStringToWasm0(storage_context, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len2 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr2) {
        wasm.__wbindgen_free(ptr2, len2 * 1, 1);
      }
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.encrypt_wallet_envelope_js(ptr0, len0, ptr1, len1, ptr2, len2);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function entropy_to_mnemonic(entropy_hex) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(entropy_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.entropy_to_mnemonic(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function format_address_bech32m_js(network, version, addr_hash_hex) {
  let deferred5_0;
  let deferred5_1;
  try {
    const val3 = +version;
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(network, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(addr_hash_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.format_address_bech32m_js(ptr0, len0, val3, ptr1, len1);
    var ptr4 = ret[0];
    var len4 = ret[1];
    if (ret[3]) {
      ptr4 = 0;
      len4 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred5_0 = ptr4;
    deferred5_1 = len4;
    return getStringFromWasm0(ptr4, len4);
  } finally {
    wasm.__wbindgen_free(deferred5_0, deferred5_1, 1);
  }
}
function format_address_legacy_js(version, addr_hash_hex) {
  let deferred4_0;
  let deferred4_1;
  try {
    const val2 = +version;
    const ptr0 = passStringToWasm0(addr_hash_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.format_address_legacy_js(val2, ptr0, len0);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function generate_mnemonic() {
  let deferred2_0;
  let deferred2_1;
  try {
    const ret = wasm.generate_mnemonic();
    var ptr1 = ret[0];
    var len1 = ret[1];
    if (ret[3]) {
      ptr1 = 0;
      len1 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred2_0 = ptr1;
    deferred2_1 = len1;
    return getStringFromWasm0(ptr1, len1);
  } finally {
    wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
  }
}
function mldsa65_keygen_js() {
  let deferred2_0;
  let deferred2_1;
  try {
    const ret = wasm.mldsa65_keygen_js();
    var ptr1 = ret[0];
    var len1 = ret[1];
    if (ret[3]) {
      ptr1 = 0;
      len1 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred2_0 = ptr1;
    deferred2_1 = len1;
    return getStringFromWasm0(ptr1, len1);
  } finally {
    wasm.__wbindgen_free(deferred2_0, deferred2_1, 1);
  }
}
function mldsa65_sign_bft_js(secret_key_hex, digest_hex) {
  let deferred4_0;
  let deferred4_1;
  try {
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(secret_key_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(digest_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.mldsa65_sign_bft_js(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function mldsa65_verify_bft_js(pubkey_hex, digest_hex, sig_hex) {
  let ptr0, len0, ptr1, len1, ptr2, len2;
  try {
    ptr0 = passStringToWasm0(pubkey_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(digest_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
    ptr2 = passStringToWasm0(sig_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len2 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr2) {
      wasm.__wbindgen_free(ptr2, len2 * 1, 1);
    }
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.mldsa65_verify_bft_js(ptr0, len0, ptr1, len1, ptr2, len2);
  if (ret[2]) {
    throw takeFromExternrefTable0(ret[1]);
  }
  return ret[0] !== 0;
}
function mnemonic_to_seed(phrase) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(phrase, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.mnemonic_to_seed(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function multisig_address_hash_hex(threshold, pubkeys_json) {
  let deferred4_0;
  let deferred4_1;
  try {
    const val2 = +threshold;
    const ptr0 = passStringToWasm0(pubkeys_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.multisig_address_hash_hex(val2, ptr0, len0);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function parse_address_js(address, expected_network) {
  let deferred4_0;
  let deferred4_1;
  try {
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(address, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = isLikeNone(expected_network) ? 0 : passStringToWasm0(expected_network, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.parse_address_js(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function parse_legacy_address_js(address) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(address, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.parse_legacy_address_js(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function parse_plaintext_wallet_envelope_js(envelope_json) {
  let deferred3_0;
  let deferred3_1;
  try {
    const ptr0 = passStringToWasm0(envelope_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    const len0 = WASM_VECTOR_LEN;
    const ret = wasm.parse_plaintext_wallet_envelope_js(ptr0, len0);
    var ptr2 = ret[0];
    var len2 = ret[1];
    if (ret[3]) {
      ptr2 = 0;
      len2 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred3_0 = ptr2;
    deferred3_1 = len2;
    return getStringFromWasm0(ptr2, len2);
  } finally {
    wasm.__wbindgen_free(deferred3_0, deferred3_1, 1);
  }
}
function sqisign_sign_hex(secret_key_hex, message_hex) {
  let deferred4_0;
  let deferred4_1;
  try {
    let ptr0, len0, ptr1, len1;
    try {
      ptr0 = passStringToWasm0(secret_key_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len0 = WASM_VECTOR_LEN;
      ptr1 = passStringToWasm0(message_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
      len1 = WASM_VECTOR_LEN;
    } catch (e) {
      if (ptr1) {
        wasm.__wbindgen_free(ptr1, len1 * 1, 1);
      }
      if (ptr0) {
        wasm.__wbindgen_free(ptr0, len0 * 1, 1);
      }
      throw e;
    }
    const ret = wasm.sqisign_sign_hex(ptr0, len0, ptr1, len1);
    var ptr3 = ret[0];
    var len3 = ret[1];
    if (ret[3]) {
      ptr3 = 0;
      len3 = 0;
      throw takeFromExternrefTable0(ret[2]);
    }
    deferred4_0 = ptr3;
    deferred4_1 = len3;
    return getStringFromWasm0(ptr3, len3);
  } finally {
    wasm.__wbindgen_free(deferred4_0, deferred4_1, 1);
  }
}
function sqisign_verify_hex(pubkey_hex, message_hex, sig_hex) {
  let ptr0, len0, ptr1, len1, ptr2, len2;
  try {
    ptr0 = passStringToWasm0(pubkey_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(message_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
    ptr2 = passStringToWasm0(sig_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len2 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr2) {
      wasm.__wbindgen_free(ptr2, len2 * 1, 1);
    }
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.sqisign_verify_hex(ptr0, len0, ptr1, len1, ptr2, len2);
  if (ret[2]) {
    throw takeFromExternrefTable0(ret[1]);
  }
  return ret[0] !== 0;
}
function validate_mnemonic(phrase) {
  const ptr0 = passStringToWasm0(phrase, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
  const len0 = WASM_VECTOR_LEN;
  const ret = wasm.validate_mnemonic(ptr0, len0);
  return ret !== 0;
}
function verify_tx_signatures(tx_hex, spent_utxos_json) {
  let ptr0, len0, ptr1, len1;
  try {
    ptr0 = passStringToWasm0(tx_hex, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len0 = WASM_VECTOR_LEN;
    ptr1 = passStringToWasm0(spent_utxos_json, wasm.__wbindgen_malloc, wasm.__wbindgen_realloc);
    len1 = WASM_VECTOR_LEN;
  } catch (e) {
    if (ptr1) {
      wasm.__wbindgen_free(ptr1, len1 * 1, 1);
    }
    if (ptr0) {
      wasm.__wbindgen_free(ptr0, len0 * 1, 1);
    }
    throw e;
  }
  const ret = wasm.verify_tx_signatures(ptr0, len0, ptr1, len1);
  if (ret[2]) {
    throw takeFromExternrefTable0(ret[1]);
  }
  return ret[0] !== 0;
}
function __wbg_get_imports() {
  const import0 = {
    __proto__: null,
    __wbg___wbindgen_is_function_741ff2bb612836f5: function(arg0) {
      const ret = typeof arg0 === "function";
      return ret;
    },
    __wbg___wbindgen_is_object_8b968c3ab8e96595: function(arg0) {
      const val = arg0;
      const ret = typeof val === "object" && val !== null;
      return ret;
    },
    __wbg___wbindgen_is_string_fc456fee5d3317de: function(arg0) {
      const ret = typeof arg0 === "string";
      return ret;
    },
    __wbg___wbindgen_is_undefined_be5b34249ff1fc15: function(arg0) {
      const ret = arg0 === void 0;
      return ret;
    },
    __wbg___wbindgen_throw_4c88d8bf264fd984: function(arg0, arg1) {
      throw new Error(getStringFromWasm0(arg0, arg1));
    },
    __wbg_call_a410eb4b59ed5965: function() {
      return handleError(function(arg0, arg1, arg2) {
        const ret = arg0.call(arg1, arg2);
        return ret;
      }, arguments);
    },
    __wbg_crypto_23f565a907d30078: function(arg0) {
      const ret = arg0.crypto;
      return ret;
    },
    __wbg_getRandomValues_d2908e0b99612b91: function() {
      return handleError(function(arg0, arg1) {
        arg0.getRandomValues(arg1);
      }, arguments);
    },
    __wbg_length_186163212ffe79c3: function(arg0) {
      const ret = arg0.length;
      return ret;
    },
    __wbg_msCrypto_d5f06fad6bf1409b: function(arg0) {
      const ret = arg0.msCrypto;
      return ret;
    },
    __wbg_new_with_length_01b143a7e5dd5a3e: function(arg0) {
      const ret = new Uint8Array(arg0 >>> 0);
      return ret;
    },
    __wbg_node_86166ff8ce1f2002: function(arg0) {
      const ret = arg0.node;
      return ret;
    },
    __wbg_process_91f425a63f58e399: function(arg0) {
      const ret = arg0.process;
      return ret;
    },
    __wbg_prototypesetcall_13162965d1fe7aa3: function(arg0, arg1, arg2) {
      Uint8Array.prototype.set.call(getArrayU8FromWasm0(arg0, arg1), arg2);
    },
    __wbg_randomFillSync_34b023059e3363de: function() {
      return handleError(function(arg0, arg1) {
        arg0.randomFillSync(arg1);
      }, arguments);
    },
    __wbg_require_9a7d8cc2e1d275c0: function() {
      return handleError(function() {
        const ret = module.require;
        return ret;
      }, arguments);
    },
    __wbg_static_accessor_GLOBAL_THIS_003ee833af9699fc: function() {
      const ret = typeof globalThis === "undefined" ? void 0 : globalThis;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_static_accessor_GLOBAL_e4293fb22cbe77da: function() {
      const ret = typeof global === "undefined" ? void 0 : global;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_static_accessor_SELF_53bb20457401453d: function() {
      const ret = typeof self === "undefined" ? void 0 : self;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_static_accessor_WINDOW_b5e0810bfecb7feb: function() {
      const ret = typeof window === "undefined" ? void 0 : window;
      return isLikeNone(ret) ? 0 : addToExternrefTable0(ret);
    },
    __wbg_subarray_58f388a9247ac0bb: function(arg0, arg1, arg2) {
      const ret = arg0.subarray(arg1 >>> 0, arg2 >>> 0);
      return ret;
    },
    __wbg_versions_6e128a981b0df859: function(arg0) {
      const ret = arg0.versions;
      return ret;
    },
    __wbindgen_generic_0000000000000001: function(arg0, arg1) {
      const ret = getArrayU8FromWasm0(arg0, arg1);
      return ret;
    },
    __wbindgen_generic_0000000000000002: function(arg0, arg1) {
      const ret = getStringFromWasm0(arg0, arg1);
      return ret;
    },
    __wbindgen_init_externref_table: function() {
      const table = wasm.__wbindgen_externrefs;
      table.set(0, void 0);
      table.set(1024, void 0);
      table.set(1025, null);
      table.set(1026, true);
      table.set(1027, false);
    }
  };
  return {
    __proto__: null,
    "./scruple_sdk_wasm_bg.js": import0
  };
}
function addToExternrefTable0(obj) {
  const idx = wasm.__externref_table_alloc();
  wasm.__wbindgen_externrefs.set(idx, obj);
  return idx;
}
function getArrayU8FromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return getUint8ArrayMemory0().subarray(ptr / 1, ptr / 1 + len);
}
function getStringFromWasm0(ptr, len) {
  ptr = ptr >>> 0;
  return decodeText(getUint8ArrayMemory0().subarray(ptr, ptr + len));
}
var cachedUint8ArrayMemory0 = null;
function getUint8ArrayMemory0() {
  if (cachedUint8ArrayMemory0 === null || cachedUint8ArrayMemory0.byteLength === 0) {
    cachedUint8ArrayMemory0 = new Uint8Array(wasm.memory.buffer);
  }
  return cachedUint8ArrayMemory0;
}
function handleError(f, args) {
  try {
    return f.apply(this, args);
  } catch (e) {
    const idx = addToExternrefTable0(e);
    wasm.__wbindgen_exn_store(idx);
  }
}
function isLikeNone(x) {
  return x === void 0 || x === null;
}
function passStringToWasm0(arg, malloc, realloc) {
  if (realloc === void 0) {
    const buf = cachedTextEncoder.encode(arg);
    const ptr2 = malloc(buf.length, 1) >>> 0;
    getUint8ArrayMemory0().subarray(ptr2, ptr2 + buf.length).set(buf);
    WASM_VECTOR_LEN = buf.length;
    return ptr2;
  }
  let len = arg.length;
  let ptr = malloc(len, 1) >>> 0;
  const mem = getUint8ArrayMemory0();
  let offset = 0;
  for (; offset < len; offset++) {
    const code = arg.charCodeAt(offset);
    if (code > 127) break;
    mem[ptr + offset] = code;
  }
  if (offset !== len) {
    if (offset !== 0) {
      arg = arg.slice(offset);
    }
    ptr = realloc(ptr, len, len = offset + arg.length * 3, 1) >>> 0;
    const view = getUint8ArrayMemory0().subarray(ptr + offset, ptr + len);
    const ret = cachedTextEncoder.encodeInto(arg, view);
    offset += ret.written;
    ptr = realloc(ptr, len, offset, 1) >>> 0;
  }
  WASM_VECTOR_LEN = offset;
  return ptr;
}
function takeFromExternrefTable0(idx) {
  const value = wasm.__wbindgen_externrefs.get(idx);
  wasm.__externref_table_dealloc(idx);
  return value;
}
var cachedTextDecoder = new TextDecoder("utf-8", { ignoreBOM: true });
cachedTextDecoder.decode();
var MAX_SAFARI_DECODE_BYTES = 2146435072;
var numBytesDecoded = 0;
function decodeText(bytes) {
  numBytesDecoded += bytes.length;
  if (numBytesDecoded >= MAX_SAFARI_DECODE_BYTES) {
    cachedTextDecoder = new TextDecoder("utf-8", { ignoreBOM: true });
    cachedTextDecoder.decode();
    numBytesDecoded = bytes.length;
  }
  return cachedTextDecoder.decode(bytes);
}
var cachedTextEncoder = new TextEncoder();
if (!("encodeInto" in cachedTextEncoder)) {
  cachedTextEncoder.encodeInto = function(arg, view) {
    const buf = cachedTextEncoder.encode(arg);
    view.set(buf);
    return {
      read: arg.length,
      written: buf.length
    };
  };
}
var WASM_VECTOR_LEN = 0;
var wasm;
function __wbg_finalize_init(instance, module2) {
  wasm = instance.exports;
  cachedUint8ArrayMemory0 = null;
  wasm.__wbindgen_start();
  return wasm;
}
async function __wbg_load(module2, imports) {
  if (typeof Response === "function" && module2 instanceof Response) {
    if (!module2.ok) {
      throw new Error(`failed to fetch Wasm: ${module2.status} ${module2.statusText} fetching '${module2.url}'`);
    }
    if (typeof WebAssembly.instantiateStreaming === "function") {
      try {
        return await WebAssembly.instantiateStreaming(module2, imports);
      } catch (e) {
        const validResponse = expectedResponseType(module2.type);
        if (validResponse && module2.headers.get("Content-Type") !== "application/wasm") {
          console.warn("`WebAssembly.instantiateStreaming` failed because your server does not serve Wasm with `application/wasm` MIME type. Falling back to `WebAssembly.instantiate` which is slower. Original error:\n", e);
        } else {
          throw e;
        }
      }
    }
    const bytes = await module2.arrayBuffer();
    return await WebAssembly.instantiate(bytes, imports);
  } else {
    const instance = await WebAssembly.instantiate(module2, imports);
    if (instance instanceof WebAssembly.Instance) {
      return { instance, module: module2 };
    } else {
      return instance;
    }
  }
  function expectedResponseType(type) {
    switch (type) {
      case "basic":
      case "cors":
      case "default":
        return true;
    }
    return false;
  }
}
function initSync(module2) {
  if (wasm !== void 0) return wasm;
  if (module2 !== void 0) {
    if (Object.getPrototypeOf(module2) === Object.prototype) {
      ({ module: module2 } = module2);
    } else {
      console.warn("using deprecated parameters for `initSync()`; pass a single object instead");
    }
  }
  const imports = __wbg_get_imports();
  if (!(module2 instanceof WebAssembly.Module)) {
    module2 = new WebAssembly.Module(module2);
  }
  const instance = new WebAssembly.Instance(module2, imports);
  return __wbg_finalize_init(instance);
}
var __wbg_init_promise;
async function __wbg_init(module_or_path) {
  if (wasm !== void 0) return wasm;
  if (__wbg_init_promise === void 0) {
    __wbg_init_promise = __wbg_init_once(module_or_path);
    __wbg_init_promise.catch(() => {
      __wbg_init_promise = void 0;
    });
  }
  return __wbg_init_promise;
}
async function __wbg_init_once(module_or_path) {
  if (module_or_path !== void 0) {
    if (Object.getPrototypeOf(module_or_path) === Object.prototype) {
      ({ module_or_path } = module_or_path);
    } else {
      console.warn("using deprecated parameters for the initialization function; pass a single object instead");
    }
  }
  if (module_or_path === void 0) {
    module_or_path = new URL("scruple_sdk_wasm_bg.wasm", import.meta.url);
  }
  const imports = __wbg_get_imports();
  if (typeof module_or_path === "string" || typeof Request === "function" && module_or_path instanceof Request || typeof URL === "function" && module_or_path instanceof URL) {
    module_or_path = fetch(module_or_path);
  }
  const { instance, module: module2 } = await __wbg_load(await module_or_path, imports);
  return __wbg_finalize_init(instance);
}

// src/crypto/wasm-loader.ts
var initPromise = null;
var initialized = false;
function isNodeRuntime() {
  return typeof process !== "undefined" && typeof process.versions === "object" && typeof process.versions.node === "string";
}
async function resolveDefaultNodeWasmBytes() {
  const [{ readFile }, { fileURLToPath }, { dirname, resolve }] = await Promise.all([
    import('fs/promises'),
    import('url'),
    import('path')
  ]);
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    // Built package (`dist/crypto/index.js` or `dist/index.js` -> `dist/wasm/scruple_sdk_wasm_bg.wasm`)
    resolve(here, "../wasm/scruple_sdk_wasm_bg.wasm"),
    resolve(here, "./wasm/scruple_sdk_wasm_bg.wasm"),
    // Source / Vitest execution (`src/crypto/wasm-loader.ts` -> `src/wasm/pkg/scruple_sdk_wasm_bg.wasm`)
    resolve(here, "../wasm/pkg/scruple_sdk_wasm_bg.wasm"),
    resolve(here, "../../src/wasm/pkg/scruple_sdk_wasm_bg.wasm"),
    resolve(here, "../../dist/wasm/scruple_sdk_wasm_bg.wasm")
  ];
  for (const candidate of candidates) {
    try {
      const buf = await readFile(candidate);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    } catch {
    }
  }
  throw new CryptoError(
    `Could not locate scruple_sdk_wasm_bg.wasm in Node.js (searched: ${candidates.join(", ")})`
  );
}
async function initScrupleCrypto(source) {
  if (initialized) {
    return scruple_sdk_wasm_exports;
  }
  if (!initPromise) {
    initPromise = (async () => {
      try {
        if (source !== void 0) {
          await __wbg_init({ module_or_path: source });
        } else if (isNodeRuntime()) {
          const bytes = await resolveDefaultNodeWasmBytes();
          await __wbg_init({ module_or_path: bytes });
        } else {
          await __wbg_init();
        }
        initialized = true;
        return scruple_sdk_wasm_exports;
      } catch (err) {
        initPromise = null;
        throw new CryptoError(
          `Failed to initialize Scruple WASM engine: ${err instanceof Error ? err.message : String(err)}`,
          err
        );
      }
    })();
  }
  return initPromise;
}
function isScrupleCryptoInitialized() {
  return initialized;
}

// src/crypto/index.ts
function wrapError(fn, ErrorCtor = CryptoError) {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ErrorCtor) throw err;
    throw new ErrorCtor(err instanceof Error ? err.message : String(err), err);
  }
}
async function generateMnemonic() {
  const w = await initScrupleCrypto();
  return wrapError(() => w.generate_mnemonic());
}
async function validateMnemonic(phrase) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.validate_mnemonic(phrase));
}
async function mnemonicToSeed(phrase) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.mnemonic_to_seed(phrase));
    return {
      masterSeedHex: raw.master_seed_hex,
      entropyHex: raw.entropy_hex
    };
  });
}
async function entropyToMnemonic(entropyHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.entropy_to_mnemonic(entropyHex));
}
async function blake3Hash(dataHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.blake3_hash_hex(dataHex));
}
async function blake3DomainHash(domain, dataHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.blake3_domain_hash_hex(domain, dataHex));
}
function mapHdKey(k) {
  return {
    index: k.index,
    pubkeyHex: k.pubkey_hex,
    secretKeyHex: k.secret_key_hex,
    addrHashHex: k.addr_hash_hex,
    legacyAddress: k.legacy_address,
    mainnetAddress: k.mainnet_address,
    testnetAddress: k.testnet_address,
    devnetAddress: k.devnet_address
  };
}
async function deriveHdKey(masterSeedHex, index) {
  const w = await initScrupleCrypto();
  return wrapError(() => mapHdKey(JSON.parse(w.derive_hd_key(masterSeedHex, index))));
}
async function deriveHdKeysBatch(masterSeedHex, indices) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.derive_hd_keys_batch(masterSeedHex, JSON.stringify(indices)));
    return raw.map(mapHdKey);
  });
}
async function deriveMultisigHdKey(masterSeedHex, account, index) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.derive_multisig_hd_key(masterSeedHex, account, index));
    return {
      pubkeyHex: raw.pubkey_hex,
      secretKeyHex: raw.secret_key_hex,
      addrHashHex: raw.addr_hash_hex
    };
  });
}
async function sqisignSign(secretKeyHex, messageHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.sqisign_sign_hex(secretKeyHex, messageHex));
}
async function sqisignVerify(pubkeyHex, messageHex, signatureHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.sqisign_verify_hex(pubkeyHex, messageHex, signatureHex));
}
async function addressHashFromPubkey(pubkeyHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.address_hash_from_pubkey_hex(pubkeyHex));
}
async function multisigAddressHash(threshold, sortedPubkeysHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.multisig_address_hash_hex(threshold, JSON.stringify(sortedPubkeysHex)));
}
async function formatAddressBech32m(network, version, addrHashHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.format_address_bech32m_js(network, version, addrHashHex));
}
async function formatAddressLegacy(version, addrHashHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.format_address_legacy_js(version, addrHashHex));
}
async function parseAddress(address, expectedNetwork) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.parse_address_js(address, expectedNetwork));
    return {
      version: raw.version,
      addrHashHex: raw.addr_hash_hex,
      network: raw.network ?? void 0,
      isBech32m: raw.is_bech32m,
      legacyAddress: raw.legacy_address
    };
  }, InvalidAddressError);
}
async function parseLegacyAddress(address) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.parse_legacy_address_js(address));
    return {
      version: raw.version,
      addrHashHex: raw.addr_hash_hex,
      network: void 0,
      isBech32m: false,
      legacyAddress: raw.legacy_address
    };
  }, InvalidAddressError);
}
async function validateAddress(address, expectedNetwork) {
  try {
    await parseAddress(address, expectedNetwork);
    return true;
  } catch {
    return false;
  }
}
function mapInputsToWire(inputs) {
  return inputs.map((i) => ({
    outpoint: {
      height: i.outpoint.height.toString(),
      tx_index: i.outpoint.txIndex,
      out_index: i.outpoint.outIndex
    },
    txid_hex: i.txidHex,
    amount: i.amount.toString(),
    addr_version: i.addrVersion,
    addr_hash_hex: i.addrHashHex,
    is_coinbase: Boolean(i.isCoinbase),
    pubkey_hex: i.pubkeyHex,
    secret_key_hex: i.secretKeyHex
  }));
}
function mapOutputsToWire(outputs) {
  return outputs.map((o) => ({
    addr_version: o.addrVersion,
    addr_hash_hex: o.addrHashHex,
    amount: o.amount.toString()
  }));
}
async function buildAndSignTx(inputs, outputs) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(
      w.build_and_sign_tx(
        JSON.stringify({
          inputs: mapInputsToWire(inputs),
          outputs: mapOutputsToWire(outputs)
        })
      )
    );
    return {
      txHex: raw.tx_hex,
      txid: raw.txid,
      wtxid: raw.wtxid,
      sizeBytes: raw.size_bytes,
      feeGrains: BigInt(raw.fee_grains),
      inputs: raw.inputs.map((i) => ({
        height: BigInt(i.height),
        txIndex: i.tx_index,
        outIndex: i.out_index
      })),
      outputs: raw.outputs.map((o) => ({
        addrVersion: o.addr_version,
        addrHashHex: o.addr_hash_hex,
        amount: BigInt(o.amount)
      }))
    };
  });
}
async function buildAndSignRbfBump(inputs, outputs, shrinkSigners = []) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(
      w.build_and_sign_rbf_bump(
        JSON.stringify({
          inputs: mapInputsToWire(inputs),
          outputs: mapOutputsToWire(outputs),
          shrink_signers: shrinkSigners.map((s) => ({
            old_txid_hex: s.oldTxidHex,
            pubkey_hex: s.pubkeyHex,
            secret_key_hex: s.secretKeyHex
          }))
        })
      )
    );
    return {
      bumpHex: raw.bump_hex,
      txHex: raw.tx_hex,
      txid: raw.txid,
      wtxid: raw.wtxid,
      sizeBytes: raw.size_bytes,
      feeGrains: BigInt(raw.fee_grains),
      shrinkProofCount: raw.shrink_proof_count
    };
  });
}
function mapDecodedTx(raw) {
  return {
    coinbaseHeight: raw.coinbase_height !== null ? BigInt(raw.coinbase_height) : void 0,
    inputs: raw.inputs.map((i) => ({
      height: BigInt(i.height),
      txIndex: i.tx_index,
      outIndex: i.out_index
    })),
    outputs: raw.outputs.map((o) => ({
      addrVersion: o.addr_version,
      addrHashHex: o.addr_hash_hex,
      amount: BigInt(o.amount)
    })),
    auth: raw.auth.map((a) => ({
      kind: a.kind,
      addrVersion: a.addr_version,
      addrHashHex: a.addr_hash_hex,
      pubkeyHex: a.pubkey_hex ?? void 0,
      threshold: a.threshold ?? void 0,
      pubkeysHex: a.pubkeys_hex ?? void 0
    })),
    txid: raw.txid,
    wtxid: raw.wtxid,
    sizeBytes: raw.size_bytes
  };
}
async function decodeTransaction(txHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => mapDecodedTx(JSON.parse(w.decode_tx(txHex))));
}
async function verifyTransactionSignatures(txHex, spentUtxos) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.verify_tx_signatures(
      txHex,
      JSON.stringify(
        spentUtxos.map((u) => ({
          txid_hex: u.txidHex,
          addr_version: u.addrVersion,
          addr_hash_hex: u.addrHashHex,
          amount: u.amount.toString(),
          is_coinbase: Boolean(u.isCoinbase)
        }))
      )
    )
  );
}
async function decodeTxBump(bumpHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.decode_tx_bump(bumpHex));
    return {
      tx: mapDecodedTx(raw.tx),
      shrinkProofOldTxids: raw.shrink_proof_old_txids
    };
  });
}
async function encryptWalletEnvelope(walletJson, passphrase, storageContext) {
  const w = await initScrupleCrypto();
  const payload = typeof walletJson === "string" ? walletJson : JSON.stringify(walletJson);
  return wrapError(() => w.encrypt_wallet_envelope_js(payload, passphrase, storageContext));
}
async function decryptWalletEnvelope(envelopeJson, passphrase, expectedStorageContext) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.decrypt_encrypted_wallet_envelope_js(envelopeJson, passphrase, expectedStorageContext)
  );
}
async function parsePlaintextWalletEnvelope(envelopeJson) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.parse_plaintext_wallet_envelope_js(envelopeJson));
}
async function mldsa65Keygen() {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.mldsa65_keygen_js());
    return { pubkeyHex: raw.pubkey_hex, secretKeyHex: raw.secret_key_hex };
  });
}
async function mldsa65SignBft(secretKeyHex, digestHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.mldsa65_sign_bft_js(secretKeyHex, digestHex));
}
async function mldsa65VerifyBft(pubkeyHex, digestHex, sigHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.mldsa65_verify_bft_js(pubkeyHex, digestHex, sigHex));
}
async function computeFederationId(info) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.ecash_compute_federation_id_js(JSON.stringify(info)));
}
async function computeEpochAttestationDigest(params) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.ecash_epoch_attestation_digest_js(
      params.federationId,
      params.epochId.toString(),
      params.epochTimestamp.toString(),
      params.treeId,
      params.leafCount,
      params.anchorRootHex
    )
  );
}
async function computeMintQuoteAttestationDigest(params) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.ecash_mint_quote_attestation_digest_js(
      params.federationId,
      params.quoteId,
      params.address,
      params.amountGrains.toString(),
      params.expiryUnix.toString(),
      params.claimPubkeyHex
    )
  );
}
async function verifyFederationInfo(info) {
  const w = await initScrupleCrypto();
  wrapError(() => w.ecash_verify_federation_info(JSON.stringify(info)), AttestationError);
}
async function verifyMintQuoteAttestation(info, quote) {
  const w = await initScrupleCrypto();
  wrapError(
    () => w.ecash_verify_mint_quote(JSON.stringify(info), JSON.stringify(quote)),
    AttestationError
  );
}
async function verifyMerkleRootAttestation(info, root, freshness) {
  const w = await initScrupleCrypto();
  wrapError(
    () => w.ecash_verify_merkle_root(
      JSON.stringify(info),
      JSON.stringify(root),
      freshness?.minEpochId?.toString(),
      freshness?.minEpochTimestamp?.toString()
    ),
    AttestationError
  );
}
async function verifyMintResponseAttestation(info, resp, expectedLeafCount, options) {
  const w = await initScrupleCrypto();
  wrapError(
    () => w.ecash_verify_mint_response(
      JSON.stringify(info),
      JSON.stringify(resp),
      expectedLeafCount,
      options?.expectedQuoteId,
      options?.expectedTreeId,
      options?.minEpochId?.toString(),
      options?.minEpochTimestamp?.toString()
    ),
    AttestationError
  );
}
async function verifySwapResponseAttestation(info, resp, expectedLeafCount, expectedRequestId, expectedOutTreeId, freshness) {
  const w = await initScrupleCrypto();
  wrapError(
    () => w.ecash_verify_swap_response(
      JSON.stringify(info),
      JSON.stringify(resp),
      expectedLeafCount,
      expectedRequestId,
      expectedOutTreeId,
      freshness?.minEpochId?.toString(),
      freshness?.minEpochTimestamp?.toString()
    ),
    AttestationError
  );
}
async function verifyAndExtractSubtreePath(info, subtree, attestedRoot, leafIndex, expectedCommitmentHex, freshness) {
  if (!attestedRoot) {
    throw new AttestationError(
      "attestedRoot is required for verifyAndExtractSubtreePath (unverified subtree extraction is forbidden)"
    );
  }
  const w = await initScrupleCrypto();
  return wrapError(
    () => JSON.parse(
      w.ecash_verify_and_extract_subtree_path(
        JSON.stringify(info),
        JSON.stringify(subtree),
        JSON.stringify(attestedRoot),
        leafIndex,
        expectedCommitmentHex,
        freshness?.minEpochId?.toString(),
        freshness?.minEpochTimestamp?.toString()
      )
    ),
    AttestationError
  );
}
async function verifyMerklePath(siblingsHex, commitmentHex, leafIndex, anchorRootHex) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.ecash_verify_merkle_path(JSON.stringify(siblingsHex), commitmentHex, leafIndex, anchorRootHex)
  );
}
async function deriveEcashNoteSecret(masterSeedHex, federationIdHex, treeId, counter) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(
      w.ecash_derive_note_secret(masterSeedHex, federationIdHex, treeId, counter)
    );
    return {
      secretHex: raw.secret_hex,
      noteIdHex: raw.note_id_hex,
      hintTagHex: raw.hint_tag_hex
    };
  });
}
async function deriveMintClaimKeypair(masterSeedHex, federationIdHex, index) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(
      w.ecash_derive_mint_claim_keypair(masterSeedHex, federationIdHex, index)
    );
    return {
      pubkeyHex: raw.pubkey_hex,
      secretKeyHex: raw.secret_key_hex,
      addrHashHex: raw.addr_hash_hex
    };
  });
}
async function deriveUserLockKeypair(masterSeedHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.ecash_derive_user_lock_keypair(masterSeedHex));
    return {
      pubkeyHex: raw.pubkey_hex,
      secretKeyHex: raw.secret_key_hex,
      addrHashHex: raw.addr_hash_hex
    };
  });
}
async function signMintClaim(params) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.ecash_sign_mint_claim(
      params.secretKeyHex,
      params.federationId,
      params.quoteId,
      params.treeId,
      params.creditedGrains.toString(),
      JSON.stringify(params.outputs)
    )
  );
}
async function encryptRecoveryHint(secretHex, amountGrains, lockHashHex) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => JSON.parse(
      w.ecash_encrypt_recovery_hint(secretHex, amountGrains.toString(), lockHashHex)
    )
  );
}
async function decryptRecoveryHint(secretHex, ciphertextHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.ecash_decrypt_recovery_hint(secretHex, ciphertextHex));
    return {
      amountGrains: BigInt(raw.amount),
      lockHashHex: raw.lock_hash_hex
    };
  });
}
async function computeNotePrimitives(params) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(
      w.ecash_compute_note_primitives(
        params.federationId,
        params.treeId,
        params.amountGrains.toString(),
        params.lockHashHex,
        params.secretHex
      )
    );
    return {
      noteIdHex: raw.note_id_hex,
      commitmentHex: raw.commitment_hex,
      nullifierHex: raw.nullifier_hex
    };
  });
}
async function computeHtlcDigest(preimageHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.ecash_compute_htlc_digest_js(preimageHex));
}
async function computeContextSecret(contextHashHex, noteIndex, saltHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => w.ecash_compute_context_secret_js(contextHashHex, noteIndex, saltHex));
}
function lockToRaw(lock) {
  if (lock.kind === "p2pk") {
    return {
      kind: "p2pk",
      receiver_pk_hex: lock.receiverPkHex,
      locktime: lock.locktime.toString(),
      refund_pk_hex: lock.refundPkHex
    };
  }
  return {
    kind: "htlc",
    htlc_digest_hex: lock.htlcDigestHex,
    receiver_pk_hex: lock.receiverPkHex,
    locktime: lock.locktime.toString(),
    refund_pk_hex: lock.refundPkHex
  };
}
function rawToLock(raw) {
  if (raw.kind === "p2pk") {
    return {
      kind: "p2pk",
      receiverPkHex: raw.receiver_pk_hex,
      locktime: BigInt(raw.locktime),
      refundPkHex: raw.refund_pk_hex
    };
  }
  return {
    kind: "htlc",
    htlcDigestHex: raw.htlc_digest_hex,
    receiverPkHex: raw.receiver_pk_hex,
    locktime: BigInt(raw.locktime),
    refundPkHex: raw.refund_pk_hex
  };
}
async function encodeLockDescriptor(lock) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.ecash_encode_lock_descriptor(JSON.stringify(lockToRaw(lock))));
    return { lockHashHex: raw.lock_hash_hex, lockDescHex: raw.lock_desc_hex };
  });
}
async function decodeLockDescriptor(lockDescHex) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.ecash_decode_lock_descriptor(lockDescHex));
    return { lockHashHex: raw.lock_hash_hex, lock: rawToLock(raw.lock) };
  });
}
async function encodeEcashToken(token) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.ecash_encode_token(
      JSON.stringify({
        version: 1,
        suite_id: token.suiteId ?? 1,
        fed_id_hex: token.federationId,
        gateway_url: token.gatewayUrl,
        memo: token.memo ?? "",
        notes: token.notes.map((n) => ({
          tree_id: n.treeId,
          leaf_index: n.leafIndex,
          amount: n.amount.toString(),
          secret_hex: n.secretHex,
          lock_desc_hex: n.lockDescHex,
          lock: n.lock ? lockToRaw(n.lock) : void 0
        }))
      })
    )
  );
}
async function decodeEcashToken(tokenStr) {
  const w = await initScrupleCrypto();
  return wrapError(() => {
    const raw = JSON.parse(w.ecash_decode_token(tokenStr));
    let totalGrains = 0n;
    const notes = raw.notes.map((n) => {
      const amount = BigInt(n.amount);
      totalGrains += amount;
      return {
        treeId: n.tree_id,
        leafIndex: n.leaf_index,
        amount,
        secretHex: n.secret_hex,
        lockDescHex: n.lock_desc_hex,
        lock: n.lock ? rawToLock(n.lock) : void 0,
        lockHashHex: n.lock_hash_hex ?? "0".repeat(64)
      };
    });
    return {
      version: raw.version,
      suiteId: raw.suite_id,
      federationId: raw.fed_id_hex,
      gatewayUrl: raw.gateway_url,
      memo: raw.memo,
      notes,
      totalGrains
    };
  });
}
function mapLockAuth(a) {
  if (!a || a.mode === "bearer") return void 0;
  if (a.mode === "p2pkclaim") {
    return {
      mode: "p2pkclaim",
      lock_desc_hex: a.lockDescHex,
      signer_secret_key_hex: a.signerSecretKeyHex
    };
  }
  if (a.mode === "p2pkrefund") {
    return {
      mode: "p2pkrefund",
      lock_desc_hex: a.lockDescHex,
      signer_secret_key_hex: a.signerSecretKeyHex
    };
  }
  if (a.mode === "htlcclaim") {
    return {
      mode: "htlcclaim",
      lock_desc_hex: a.lockDescHex,
      preimage_hex: a.preimageHex,
      signer_secret_key_hex: a.signerSecretKeyHex
    };
  }
  return {
    mode: "htlcrefund",
    lock_desc_hex: a.lockDescHex,
    signer_secret_key_hex: a.signerSecretKeyHex
  };
}
async function prepareAndProveSwap(params) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => JSON.parse(
      w.ecash_prepare_and_prove_swap(
        JSON.stringify({
          federation_id_hex: params.federationId,
          request_id: params.requestId,
          in_tree_id: params.inTreeId,
          out_tree_id: params.outTreeId,
          anchor_root_hex: params.anchorRootHex,
          fee: params.feeGrains.toString(),
          inputs: params.inputs.map((i) => ({
            amount: i.amount.toString(),
            lock_hash_hex: i.lockHashHex,
            secret_hex: i.secretHex,
            leaf_index: i.leafIndex,
            merkle_siblings_hex: i.merkleSiblingsHex,
            lock_auth: mapLockAuth(i.lockAuth)
          })),
          outputs: params.outputs.map((o) => ({
            amount: o.amount.toString(),
            lock_hash_hex: o.lockHashHex,
            note_id_hex: o.noteIdHex,
            recovery_hint: o.recoveryHint ?? null
          }))
        })
      )
    )
  );
}
async function prepareAndProveMelt(params) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => JSON.parse(
      w.ecash_prepare_and_prove_melt(
        JSON.stringify({
          federation_id_hex: params.federationId,
          request_id: params.requestId,
          quote_id: params.quoteId,
          in_tree_id: params.inTreeId,
          out_tree_id: params.outTreeId,
          anchor_root_hex: params.anchorRootHex,
          target_addr_version: params.targetAddrVersion,
          target_addr_hash_hex: params.targetAddrHashHex,
          payout_grains: params.payoutGrains.toString(),
          fee_reserve_grains: params.feeReserveGrains.toString(),
          fee: params.feeGrains.toString(),
          inputs: params.inputs.map((i) => ({
            amount: i.amount.toString(),
            lock_hash_hex: i.lockHashHex,
            secret_hex: i.secretHex,
            leaf_index: i.leafIndex,
            merkle_siblings_hex: i.merkleSiblingsHex,
            lock_auth: mapLockAuth(i.lockAuth)
          })),
          change_outputs: params.changeOutputs.map((o) => ({
            amount: o.amount.toString(),
            lock_hash_hex: o.lockHashHex,
            note_id_hex: o.noteIdHex,
            recovery_hint: o.recoveryHint ?? null
          })),
          refund_note_id_hex: params.refundNoteIdHex,
          refund_lock_hash_hex: params.refundLockHashHex,
          refund_recovery_hint: params.refundRecoveryHint ?? null
        })
      )
    )
  );
}
async function verifyStarkProof(publicInputs, starkProofB64) {
  const w = await initScrupleCrypto();
  return wrapError(
    () => w.ecash_verify_stark_proof(
      JSON.stringify({
        federation_id_hex: publicInputs.federationId,
        in_tree_id: publicInputs.inTreeId,
        out_tree_id: publicInputs.outTreeId,
        anchor_root_hex: publicInputs.anchorRootHex,
        nullifiers_hex: publicInputs.nullifiersHex,
        out_commitments_hex: publicInputs.outCommitmentsHex,
        in_lock_hashes_hex: publicInputs.inLockHashesHex,
        melt_amount: publicInputs.meltAmountGrains.toString(),
        fee: publicInputs.feeGrains.toString(),
        bind_digest_hex: publicInputs.bindDigestHex
      }),
      starkProofB64
    )
  );
}

export { addressHashFromPubkey, blake3DomainHash, blake3Hash, buildAndSignRbfBump, buildAndSignTx, computeContextSecret, computeEpochAttestationDigest, computeFederationId, computeHtlcDigest, computeMintQuoteAttestationDigest, computeNotePrimitives, decodeEcashToken, decodeLockDescriptor, decodeTransaction, decodeTxBump, decryptRecoveryHint, decryptWalletEnvelope, deriveEcashNoteSecret, deriveHdKey, deriveHdKeysBatch, deriveMintClaimKeypair, deriveMultisigHdKey, deriveUserLockKeypair, encodeEcashToken, encodeLockDescriptor, encryptRecoveryHint, encryptWalletEnvelope, entropyToMnemonic, formatAddressBech32m, formatAddressLegacy, generateMnemonic, initScrupleCrypto, isScrupleCryptoInitialized, mldsa65Keygen, mldsa65SignBft, mldsa65VerifyBft, mnemonicToSeed, multisigAddressHash, parseAddress, parseLegacyAddress, parsePlaintextWalletEnvelope, prepareAndProveMelt, prepareAndProveSwap, signMintClaim, sqisignSign, sqisignVerify, validateAddress, validateMnemonic, verifyAndExtractSubtreePath, verifyFederationInfo, verifyMerklePath, verifyMerkleRootAttestation, verifyMintQuoteAttestation, verifyMintResponseAttestation, verifyStarkProof, verifySwapResponseAttestation, verifyTransactionSignatures };
