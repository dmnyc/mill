import { ArrowLeft, ArrowRight, CheckCircle2, KeyRound, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { BlankSheetPrompt } from '../components/BlankSheetPrompt';
import {
  NewPhraseSource,
  useDicePhraseWaiting,
  type PhraseSource,
} from '../components/NewPhraseSource';
import { RecoveryWords } from '../components/RecoveryWords';
import { SeedPhraseQrImport } from '../components/SeedPhraseQrImport';
import { useToast } from '../components/Toast';
import {
  Button,
  ErrorText,
  Field,
  Input,
  LoadingPill,
  Textarea,
  WelcomeShell,
} from '../components/ui';
import { walletClient } from '../wallet-client';

export interface OnboardingScreenProps {
  onComplete: (status: EngineStatusSnapshot) => void;
}

function pickVerificationIndices(wordCount: number): number[] {
  const pool = Array.from({ length: wordCount }, (_, i) => i);
  const picked: number[] = [];
  for (let n = 0; n < 3 && pool.length > 0; n += 1) {
    const rand = new Uint32Array(1);
    crypto.getRandomValues(rand);
    const pos = (rand[0] ?? 0) % pool.length;
    picked.push(pool.splice(pos, 1)[0]!);
  }
  return picked.sort((a, b) => a - b);
}

function parseMnemonicInput(raw: string): string[] {
  return raw
    .replace(/\b\d+[.)]\s*/g, ' ')
    .trim()
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
}

export function OnboardingScreen({ onComplete }: OnboardingScreenProps) {
  const { pushToast } = useToast();
  const [mode, setMode] = useState<'create' | 'import'>('create');
  const [walletName, setWalletName] = useState('Primary Stash');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [importPhrase, setImportPhrase] = useState('');
  const [phraseSource, setPhraseSource] = useState<PhraseSource>('device');
  const [diceWords, setDiceWords] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createdState, setCreatedState] = useState<{
    status: EngineStatusSnapshot;
    words: string[];
    verifyIndices: number[];
  } | null>(null);
  const [backupStep, setBackupStep] = useState<'display' | 'verify'>('display');
  const [acknowledged, setAcknowledged] = useState(false);
  const [verifyInputs, setVerifyInputs] = useState<Record<number, string>>({});
  const [verifyError, setVerifyError] = useState<string | null>(null);

  const importWordCount = parseMnemonicInput(importPhrase).length;

  // Words sent from the dice tab (e.g. after the panel was closed and reopened):
  // go straight to Create with dice selected, where they're picked up.
  useDicePhraseWaiting(() => {
    if (busy || (mode === 'import' && importPhrase.trim())) return;
    setMode('create');
    setPhraseSource('dice');
    setError(null);
  }, !createdState);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    let recoveryWords: string[] | undefined;
    if (mode === 'import') {
      const parsed = parseMnemonicInput(importPhrase);
      if (parsed.length !== 24) {
        setError(`Enter exactly 24 BIP-39 recovery words (currently ${parsed.length}).`);
        return;
      }
      recoveryWords = parsed;
    } else if (phraseSource === 'dice') {
      if (!diceWords) {
        setError('Finish recording your rolls or flips first.');
        return;
      }
      recoveryWords = diceWords;
    }

    setBusy(true);
    try {
      const result = await walletClient.createVault({
        password,
        walletName: walletName.trim() || 'Primary Stash',
        recoveryWords,
        // Dice words are a brand-new phrase: it still has to be written down and verified.
        needsBackup: mode === 'create' && phraseSource === 'dice',
      });

      if (mode === 'import') {
        pushToast('SQIsign wallet imported and encrypted', 'success');
        onComplete(result.status);
      } else {
        setCreatedState({
          status: result.status,
          words: result.recoveryWords,
          verifyIndices: pickVerificationIndices(result.recoveryWords.length),
        });
        setBackupStep('display');
        setAcknowledged(false);
        setVerifyInputs({});
        setVerifyError(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create vault');
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifySubmit(event: FormEvent) {
    event.preventDefault();
    if (!createdState) return;
    setVerifyError(null);

    for (const idx of createdState.verifyIndices) {
      const expected = createdState.words[idx]?.toLowerCase() ?? '';
      const entered = (verifyInputs[idx] ?? '').trim().toLowerCase();
      if (entered !== expected) {
        setVerifyError(`Word #${idx + 1} does not match your recovery phrase.`);
        return;
      }
    }

    setBusy(true);
    try {
      const updatedStatus = await walletClient.markWalletBackedUp(
        createdState.status.activeWallet?.id,
      );
      pushToast('Recovery phrase verified. Welcome to Mill.', 'success');
      onComplete(updatedStatus);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Unable to save backup confirmation.');
    } finally {
      setBusy(false);
    }
  }

  if (createdState) {
    if (backupStep === 'verify') {
      const allFilled = createdState.verifyIndices.every(
        (idx) => (verifyInputs[idx] ?? '').trim().length > 0,
      );

      return (
        <WelcomeShell
          subtitle="Confirm three words from your recovery phrase to verify your offline backup."
          footerItems={['scruple-hd-v1', 'SQIsign L1', 'Stored locally']}
        >
          <form className="space-y-3.5" onSubmit={(e) => void handleVerifySubmit(e)}>
            <div className="space-y-3">
              {createdState.verifyIndices.map((idx) => (
                <Field
                  key={idx}
                  label={`Word #${idx + 1}`}
                  htmlFor={`mill-verify-word-${idx}`}
                >
                  <Input
                    id={`mill-verify-word-${idx}`}
                    value={verifyInputs[idx] ?? ''}
                    onChange={(e) => {
                      setVerifyInputs((prev) => ({ ...prev, [idx]: e.target.value }));
                      setVerifyError(null);
                    }}
                    placeholder={`Enter word #${idx + 1}`}
                    autoComplete="off"
                    spellCheck={false}
                    disabled={busy}
                    className="font-mono"
                  />
                </Field>
              ))}
            </div>

            {verifyError ? <ErrorText>{verifyError}</ErrorText> : null}

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <Button
                type="button"
                variant="secondary"
                size="md"
                disabled={busy}
                onClick={() => {
                  setBackupStep('display');
                  setVerifyError(null);
                }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>View Words</span>
              </Button>
              <Button type="submit" variant="primary" size="md" loading={busy} disabled={!allFilled}>
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span>Verify &amp; Open</span>
              </Button>
            </div>
          </form>
        </WelcomeShell>
      );
    }

    return (
      <WelcomeShell
        subtitle="Your encrypted vault and post-quantum SQIsign key are ready. Write down your 24 recovery words offline."
        footerItems={['PBKDF2-600k', 'AES-GCM-256', 'SQIsign L1']}
      >
        <div
          className="flex items-center gap-2 text-[13px] font-medium leading-snug"
          style={{ color: 'var(--success-text)' }}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>Vault encrypted locally and address derived</span>
        </div>

        <RecoveryWords
          words={createdState.words}
          onCopied={() => pushToast('Recovery words copied', 'warning')}
        />

        <BlankSheetPrompt />

        <label
          className="flex items-start gap-2.5 rounded-xl border p-3 text-[13px] leading-relaxed text-pretty cursor-pointer"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
            color: 'var(--text-secondary)',
          }}
        >
          <input
            type="checkbox"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
            className="mt-1 accent-[var(--accent)]"
          />
          <span>
            I have saved my 24-word recovery phrase offline. Mill never sends keys off this device.
          </span>
        </label>

        <div className="space-y-2">
          <Button
            fullWidth
            size="lg"
            disabled={!acknowledged}
            onClick={() => setBackupStep('verify')}
          >
            <span>Verify 3 Words</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button
            fullWidth
            variant="ghost"
            size="sm"
            onClick={() => {
              pushToast('Reminder: back up your 24 recovery words from the dashboard', 'warning');
              onComplete(createdState.status);
            }}
          >
            <span>I&apos;ll back up later</span>
          </Button>
        </div>
      </WelcomeShell>
    );
  }

  return (
    <WelcomeShell
      subtitle={
        <span className="inline-flex flex-col items-center gap-0.5 font-mono leading-snug">
          <span
            className="whitespace-nowrap text-[12.5px] font-medium tracking-[-0.01em]"
            style={{ color: 'var(--text-secondary)' }}
          >
            {__MILL_MINING__
              ? 'Post-quantum browser wallet & miner'
              : 'Post-quantum browser wallet'}
          </span>
          <span
            className="whitespace-nowrap text-[11.5px] tracking-[0.02em]"
            style={{ color: 'var(--text-subtle)' }}
          >
            for Scruple{' '}
            <span style={{ color: 'var(--telemetry-fg)' }}>(XSL / ℈)</span>
          </span>
        </span>
      }
      footerItems={['Local AES-256 Vault', 'PBKDF2-600k', 'SQIsign L1']}
    >
      <div
        className="grid grid-cols-2 gap-1 rounded-xl border p-1"
        style={{
          backgroundColor: 'var(--surface-soft)',
          borderColor: 'var(--border-default)',
        }}
      >
        {(['create', 'import'] as const).map((tab) => {
          const active = mode === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setError(null);
              }}
              className="h-9 rounded-lg px-2 text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                color: active ? 'var(--text-strong)' : 'var(--text-secondary)',
              }}
            >
              {tab === 'create' ? 'Create Vault' : 'Import 24 Words'}
            </button>
          );
        })}
      </div>

      <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)}>
        <Field label="Wallet Label" htmlFor="mill-wallet-name">
          <Input
            id="mill-wallet-name"
            value={walletName}
            onChange={(e) => setWalletName(e.target.value)}
            placeholder="Primary Stash"
            maxLength={40}
            disabled={busy}
          />
        </Field>

        {mode === 'create' ? (
          <NewPhraseSource
            value={phraseSource}
            onChange={(next) => {
              setPhraseSource(next);
              setError(null);
            }}
            diceWords={diceWords}
            onDiceWords={setDiceWords}
            disabled={busy}
          />
        ) : null}

        {mode === 'import' ? (
          <Field
            label="24-Word Recovery Phrase"
            htmlFor="mill-import-phrase"
            hint={`Separate words with spaces (${importWordCount} / 24 words).`}
          >
            <Textarea
              id="mill-import-phrase"
              rows={3}
              value={importPhrase}
              onChange={(e) => setImportPhrase(e.target.value)}
              placeholder="abandon ability able about above absent..."
              disabled={busy}
              className="font-mono"
            />
          </Field>
        ) : null}
        {mode === 'import' ? (
          <SeedPhraseQrImport
            disabled={busy}
            onPhrase={(phrase) => {
              setImportPhrase(phrase);
              pushToast('Recovery phrase loaded from QR code', 'success');
            }}
            onError={setError}
          />
        ) : null}

        <Field
          label="Vault Password"
          htmlFor="mill-password"
          hint="At least 8 characters to encrypt your local vault."
        >
          <Input
            id="mill-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter a strong password"
            disabled={busy}
          />
        </Field>

        <Field label="Confirm Password" htmlFor="mill-confirm-password">
          <Input
            id="mill-confirm-password"
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Repeat vault password"
            disabled={busy}
          />
        </Field>

        {error ? <ErrorText>{error}</ErrorText> : null}

        {busy ? (
          <div className="flex justify-center py-1">
            <LoadingPill label="Deriving SQIsign key & encrypting vault…" />
          </div>
        ) : null}

        <Button
          type="submit"
          fullWidth
          size="lg"
          loading={busy}
          disabled={mode === 'create' && phraseSource === 'dice' && !diceWords}
        >
          <KeyRound className="h-4 w-4" />
          <span>{mode === 'create' ? 'Create Encrypted Vault' : 'Import & Encrypt Vault'}</span>
        </Button>
      </form>
    </WelcomeShell>
  );
}
