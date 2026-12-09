import { ArrowRight, KeyRound, ShieldCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import { RecoveryWords } from '../components/RecoveryWords';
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

export function OnboardingScreen({ onComplete }: OnboardingScreenProps) {
  const { pushToast } = useToast();
  const [mode, setMode] = useState<'create' | 'import'>('create');
  const [walletName, setWalletName] = useState('Primary Harvest');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [importPhrase, setImportPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [createdState, setCreatedState] = useState<{
    status: EngineStatusSnapshot;
    words: string[];
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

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
      const parsed = importPhrase
        .trim()
        .split(/\s+/)
        .map((w) => w.toLowerCase())
        .filter(Boolean);
      if (parsed.length !== 24) {
        setError(`Enter exactly 24 recovery words (currently ${parsed.length}).`);
        return;
      }
      recoveryWords = parsed;
    }

    setBusy(true);
    try {
      const result = await walletClient.createVault({
        password,
        walletName: walletName.trim() || 'Primary Harvest',
        recoveryWords,
      });

      if (mode === 'import') {
        pushToast('Vault imported and encrypted', 'success');
        onComplete(result.status);
      } else {
        setCreatedState({ status: result.status, words: result.recoveryWords });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create vault');
    } finally {
      setBusy(false);
    }
  }

  if (createdState) {
    return (
      <WelcomeShell
        subtitle="Your encrypted mill-keystore-v1 vault is ready. Record your 24 words offline."
        footer="PBKDF2-SHA256 (600,000 rounds) · AES-GCM-256 · Local Only"
      >
        <div className="flex items-center gap-2 text-xs font-medium" style={{ color: 'var(--success-text)' }}>
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>Vault encrypted locally in extension storage</span>
        </div>

        <RecoveryWords
          words={createdState.words}
          defaultRevealed
          onCopied={() => pushToast('Recovery words copied', 'warning')}
        />

        <label
          className="flex items-start gap-2.5 rounded-xl border p-2.5 text-xs cursor-pointer"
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
            className="mt-0.5 accent-[var(--accent)]"
          />
          <span>
            I have saved my 24-word recovery phrase. Mill never transmits secrets off this device.
          </span>
        </label>

        <Button
          fullWidth
          size="lg"
          disabled={!acknowledged}
          onClick={() => {
            pushToast('Welcome to Mill', 'success');
            onComplete(createdState.status);
          }}
        >
          <span>Open Mill Wallet</span>
          <ArrowRight className="h-4 w-4" />
        </Button>
      </WelcomeShell>
    );
  }

  return (
    <WelcomeShell
      subtitle={
        __MILL_MINING__
          ? 'Independent Scruple (XSL / ℈) browser wallet & CPU miner.'
          : 'Independent Scruple (XSL / ℈) browser wallet.'
      }
      footer="mill-keystore-v1 · PBKDF2-600k + AES-GCM-256"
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
              className="h-8 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              style={{
                backgroundColor: active ? 'var(--surface-card)' : 'transparent',
                color: active ? 'var(--text-strong)' : 'var(--text-subtle)',
              }}
            >
              {tab === 'create' ? 'Create Vault' : 'Import 24 Words'}
            </button>
          );
        })}
      </div>

      <form className="space-y-3" onSubmit={(e) => void handleSubmit(e)}>
        <Field label="Wallet Label" htmlFor="mill-wallet-name">
          <Input
            id="mill-wallet-name"
            value={walletName}
            onChange={(e) => setWalletName(e.target.value)}
            placeholder="Primary Harvest"
            maxLength={40}
            disabled={busy}
          />
        </Field>

        {mode === 'import' ? (
          <Field
            label="24-Word Recovery Phrase"
            htmlFor="mill-import-phrase"
            hint="Separate words with spaces."
          >
            <Textarea
              id="mill-import-phrase"
              rows={3}
              value={importPhrase}
              onChange={(e) => setImportPhrase(e.target.value)}
              placeholder="amber barley cedar..."
              disabled={busy}
              className="font-mono"
            />
          </Field>
        ) : null}

        <Field
          label="Vault Password"
          htmlFor="mill-password"
          hint="Minimum 8 characters. Derives AES-256 key via 600,000 PBKDF2 rounds."
        >
          <Input
            id="mill-password"
            type="password"
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter strong password"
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
            <LoadingPill label="Deriving PBKDF2-600k key…" />
          </div>
        ) : null}

        <Button type="submit" fullWidth size="lg" loading={busy}>
          <KeyRound className="h-4 w-4" />
          <span>{mode === 'create' ? 'Create Encrypted Vault' : 'Import & Encrypt Vault'}</span>
        </Button>
      </form>
    </WelcomeShell>
  );
}
