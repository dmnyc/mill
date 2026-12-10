import { describe, expect, it } from 'vitest';
import { KeystoreCryptoError } from '../keystore/crypto';
import { DEFAULT_NOSTR_RELAYS } from '../keystore/migrations';
import { generateNostrKeypair } from '../nostr/crypto';
import { nip49Encrypt } from '../nostr/nip49';
import {
  buildBlankScrupleRecoverySheetPdf,
  buildNostrPaperBackupPdf,
  buildScruplePaperBackupPdf,
} from './paper-backup';
import {
  decryptVaultArchive,
  encryptVaultArchive,
  VAULT_BACKUP_FORMAT,
} from './vault-archive';

describe('mill-vault-backup-v1 encrypted archive (.mill-vault.json)', () => {
  it('encrypts and decrypts independent Scruple and Nostr collections with separate export password', async () => {
    const nostr = generateNostrKeypair();
    const archive = await encryptVaultArchive(
      {
        scrupleWallets: [
          {
            name: 'Harvest Main',
            network: 'mainnet',
            recoveryWords: Array.from({ length: 24 }, (_, i) => `grain${i + 1}`),
          },
        ],
        nostrIdentities: [
          {
            name: 'Nostr Primary',
            privkeyHex: nostr.privkeyHex,
            relays: DEFAULT_NOSTR_RELAYS,
          },
        ],
      },
      'export-secret-pass-2026',
      { iterations: 100_000 },
    );

    expect(archive.format).toBe(VAULT_BACKUP_FORMAT);
    expect(archive.version).toBe(1);
    expect(archive.counts).toEqual({ scrupleWallets: 1, nostrIdentities: 1 });

    const serialized = JSON.stringify(archive);
    expect(serialized).not.toContain('grain1');
    expect(serialized).not.toContain(nostr.privkeyHex);

    const restored = await decryptVaultArchive(serialized, 'export-secret-pass-2026');
    expect(restored.scrupleWallets).toHaveLength(1);
    expect(restored.scrupleWallets[0]?.recoveryWords).toHaveLength(24);
    expect(restored.nostrIdentities).toHaveLength(1);
    expect(restored.nostrIdentities[0]?.privkeyHex).toBe(nostr.privkeyHex);

    // Wrong export password rejects
    await expect(decryptVaultArchive(serialized, 'wrong-export-pass')).rejects.toBeInstanceOf(
      KeystoreCryptoError,
    );
  });

  it('supports exporting Nostr-only archives with zero Scruple wallets', async () => {
    const nostr = generateNostrKeypair();
    const archive = await encryptVaultArchive(
      {
        scrupleWallets: [],
        nostrIdentities: [{ name: 'Solo Nostr', privkeyHex: nostr.privkeyHex }],
      },
      'nostr-only-backup-pass',
      { iterations: 100_000 },
    );
    expect(archive.counts).toEqual({ scrupleWallets: 0, nostrIdentities: 1 });
    const restored = await decryptVaultArchive(archive, 'nostr-only-backup-pass');
    expect(restored.scrupleWallets).toEqual([]);
    expect(restored.nostrIdentities[0]?.name).toBe('Solo Nostr');
  });
});

describe('Zero-dependency vector PDF 1.4 paper backups', () => {
  it('generates valid vector PDF 1.4 documents with QR modules for Scruple and Nostr (nsec + ncryptsec)', async () => {
    const scruplePdf = buildScruplePaperBackupPdf({
      walletName: 'Primary Stash',
      network: 'mainnet',
      primaryAddress: 'xsl1ptest0000000000000000000000000000000000',
      recoveryWords: Array.from({ length: 24 }, (_, i) => `word${i + 1}`),
      createdAt: 1_700_000_000_000,
    });
    const scrupleText = new TextDecoder().decode(scruplePdf);
    expect(scrupleText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(scrupleText.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(scrupleText).toContain('/Encoding /WinAnsiEncoding');
    expect(scrupleText).toContain('MILL \\227 SCRUPLE PAPER RECOVERY SHEET');
    expect(scrupleText).not.toContain(' -- ');
    expect(scrupleText).toContain('0.67 0 0 0.67 120.5 6 cm'); // Vector Mill logo grain stalk
    expect(scrupleText).toContain('word24');
    expect(scrupleText).toContain('re f'); // Vector QR modules

    const nostr = generateNostrKeypair();
    const plainPdf = buildNostrPaperBackupPdf({
      identityName: 'Daily Signer',
      npub: nostr.npub,
      secret: nostr.nsec,
      secretKind: 'nsec',
    });
    const plainText = new TextDecoder().decode(plainPdf);
    expect(plainText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(plainText).toContain('MILL \\227 NOSTR PLAINTEXT PAPER BACKUP \\(NSEC\\)');
    expect(plainText).not.toContain(' -- ');
    expect(plainText).toContain('0.67 0 0 0.67 120.5 6 cm');
    expect(plainText).toContain('UNENCRYPTED');

    const ncryptsec = await nip49Encrypt(nostr.privkeyHex, 'paper-pass-49', { logN: 12 });
    const encPdf = buildNostrPaperBackupPdf({
      identityName: 'Cold Nostr',
      npub: nostr.npub,
      secret: ncryptsec,
      secretKind: 'ncryptsec',
    });
    const encText = new TextDecoder().decode(encPdf);
    expect(encText.startsWith('%PDF-1.4\n')).toBe(true);
    expect(encText).toContain('MILL \\227 NOSTR ENCRYPTED PAPER BACKUP \\(NIP-49\\)');
    expect(encText).not.toContain(' -- ');
    expect(encText).toContain('0.67 0 0 0.67 120.5 6 cm');
    expect(encText).toContain('PASSWORD REQUIRED TO RESTORE');
  });

  it('builds a blank handwritten recovery sheet with no secrets', () => {
    const bytes = buildBlankScrupleRecoverySheetPdf();
    const text = new TextDecoder('latin1').decode(bytes);
    expect(text.startsWith('%PDF-')).toBe(true);
    expect(text).toContain('SCRUPLE RECOVERY SHEET');
    expect(text).toContain('Contains no keys until you write them in');
    expect(text).toContain('(24.) Tj');
    expect(text).not.toContain('(25.) Tj');
  });
});
