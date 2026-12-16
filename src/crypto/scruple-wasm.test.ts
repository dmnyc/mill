import { describe, expect, it } from 'vitest';
import {
  buildAndSignScrupleTx,
  decodeScrupleTx,
  deriveScrupleAddress,
  formatScrupleBech32m,
  generateBip39Words,
  getScrupleWasmVersion,
  isValidBip39Mnemonic,
  mnemonicToMasterSeedHex,
  signScrupleSignedMessage,
  validateScrupleAddress,
  verifyScrupleSignedMessage,
} from './scruple-wasm';

describe('scruple-wasm WebAssembly bridge (SQIsign L1, BIP-39, Bech32m, UTXO tx)', () => {
  it('loads WASM module and matches pinned Scruple scruple-hd-v1 golden vector', async () => {
    expect(await getScrupleWasmVersion()).toBe('0.1.0');

    const masterSeedHex = '11'.repeat(64);
    const derived0 = await deriveScrupleAddress(masterSeedHex, 0, 'mainnet');

    // Exact pinned SQIsign 0.6.1 + ChaCha20Rng 0.3.1 golden pubkey from Scruple consensus.
    expect(derived0.pubkeyHex).toBe(
      'f7510d52ac6a1a6593c2ddc5b898e8207e11aab65b0dc31826530e7a4e4b304b945a16a642d3d07d1189b93f1507ba97eb348f6a70f56e1b286185b002cd96ba04c190b35c17630e76a0923ec4f2bceff52f05',
    );
    expect(derived0.index).toBe(0);
    expect(derived0.chain).toBe('receive');
    expect(derived0.network).toBe('mainnet');
    expect(derived0.address).toMatch(/^xsl1p[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+$/);

    // Same address hash re-encoded cleanly for testnet and devnet HRPs.
    const testnetAddr = await formatScrupleBech32m('testnet', 1, derived0.addrHashHex);
    const devnetAddr = await formatScrupleBech32m('devnet', 1, derived0.addrHashHex);
    expect(testnetAddr).toMatch(/^txsl1p/);
    expect(devnetAddr).toMatch(/^dxsl1p/);
  });

  it('generates and validates 24-word BIP-39 mnemonics and rejects invalid checksums', async () => {
    const words = await generateBip39Words();
    expect(words).toHaveLength(24);
    expect(await isValidBip39Mnemonic(words)).toBe(true);

    const seedHex = await mnemonicToMasterSeedHex(words);
    expect(seedHex).toMatch(/^[0-9a-f]{128}$/);

    // Deterministic seed from standard 24-word test vector
    const canonical24 = [
      ...Array<string>(23).fill('abandon'),
      'art',
    ];
    expect(await isValidBip39Mnemonic(canonical24)).toBe(true);
    const tampered = [...canonical24.slice(0, 23), 'abandon'];
    expect(await isValidBip39Mnemonic(tampered)).toBe(false);
    expect(await isValidBip39Mnemonic(['notaword'])).toBe(false);
  });

  it('validates Bech32m addresses, detects single-char typos, and enforces network isolation', async () => {
    const hashHex = 'ab'.repeat(32);
    const mainnet = await formatScrupleBech32m('mainnet', 1, hashHex);
    const testnet = await formatScrupleBech32m('testnet', 1, hashHex);
    const devnet = await formatScrupleBech32m('devnet', 1, hashHex);

    const okMainnet = await validateScrupleAddress(mainnet, 'mainnet');
    expect(okMainnet.valid).toBe(true);
    expect(okMainnet.network).toBe('mainnet');
    expect(okMainnet.version).toBe(1);
    expect(okMainnet.addrHashHex).toBe(hashHex);
    expect(okMainnet.isLegacy).toBe(false);

    // Cross-network mismatch must fail
    const wrongNet = await validateScrupleAddress(mainnet, 'testnet');
    expect(wrongNet.valid).toBe(false);
    expect(wrongNet.error).toBeTruthy();

    // Testnet & devnet succeed for their own networks
    expect((await validateScrupleAddress(testnet, 'testnet')).valid).toBe(true);
    expect((await validateScrupleAddress(devnet, 'devnet')).valid).toBe(true);

    // Single-character typo fails Bech32m checksum
    const lastChar = mainnet.at(-1);
    const mutated = `${mainnet.slice(0, -1)}${lastChar === 'q' ? 'p' : 'q'}`;
    expect((await validateScrupleAddress(mutated, 'mainnet')).valid).toBe(false);

    // Legacy hex format accepted and canonicalized to Bech32m
    const legacy = await validateScrupleAddress(`xsl1:${hashHex}`, 'mainnet');
    expect(legacy.valid).toBe(true);
    expect(legacy.isLegacy).toBe(true);
    expect(legacy.canonicalAddress).toBe(mainnet);
  });

  it('signs and verifies arbitrary messages and full canonical Scruple UTXO transactions', async () => {
    const masterSeedHex = '22'.repeat(64);
    const msgHex = '68656c6c6f2073637275706c65'; // "hello scruple"

    const signedMsg = await signScrupleSignedMessage(masterSeedHex, 0, msgHex);
    expect(signedMsg.pubkeyHex).toHaveLength(83 * 2);
    expect(signedMsg.sigHex).toHaveLength(176 * 2);
    expect(await verifyScrupleSignedMessage(signedMsg.pubkeyHex, msgHex, signedMsg.sigHex)).toBe(
      true,
    );
    expect(
      await verifyScrupleSignedMessage(signedMsg.pubkeyHex, `${msgHex}00`, signedMsg.sigHex),
    ).toBe(false);

    const addr0 = await deriveScrupleAddress(masterSeedHex, 0, 'mainnet');
    const change1 = await deriveScrupleAddress(masterSeedHex, 1, 'mainnet');
    const recipient = await formatScrupleBech32m('mainnet', 1, '55'.repeat(32));

    const built = await buildAndSignScrupleTx({
      network: 'mainnet',
      masterSeedHex,
      inputs: [
        {
          height: 100,
          txIndex: 0,
          outIndex: 0,
          txidHex: '33'.repeat(32),
          amountGrains: '100000000',
          addrHashHex: addr0.addrHashHex,
          hdIndex: 0,
          isCoinbase: false,
        },
      ],
      outputs: [
        {
          address: recipient,
          amountGrains: '40000000',
        },
      ],
      changeAddress: change1.address,
      feeRateGrainsPerByte: 2,
    });

    expect(built.txid).toMatch(/^[0-9a-f]{64}$/);
    expect(built.wtxid).toMatch(/^[0-9a-f]{64}$/);
    expect(built.txid).not.toBe(built.wtxid);
    expect(built.inputsCount).toBe(1);
    expect(built.outputsCount).toBe(2);
    expect(BigInt(built.feeGrains)).toBeGreaterThan(0n);
    expect(BigInt(built.changeGrains)).toBe(
      100_000_000n - 40_000_000n - BigInt(built.feeGrains),
    );

    const decoded = await decodeScrupleTx(built.rawTxHex);
    expect(decoded.txid).toBe(built.txid);
    expect(decoded.wtxid).toBe(built.wtxid);
    expect(decoded.isCoinbase).toBe(false);
    expect(decoded.inputsCount).toBe(1);
    expect(decoded.outputsCount).toBe(2);
    expect(decoded.authCount).toBe(1);
    expect(decoded.sizeBytes).toBe(built.sizeBytes);
  });
});
