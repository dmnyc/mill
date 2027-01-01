import { ArrowDownLeft, ArrowUpRight, ChevronRight, ScanLine } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { DEFAULT_TOKEN_EMOJI } from '../../ecash/emoji-token';
import { findScashTokens } from '../../ecash/token';
import type { EcashFederationView, EcashStatus, EngineResponseMap } from '../../engine/protocol';
import {
  convertAmountText,
  formatScruple,
  parseScrupleToGrains,
  type DisplayUnit,
} from '../../lib/amount';
import { openScannerTab } from '../../lib/ext';
import { claimScannedSecret } from '../../lib/scanned-secret';
import { walletClient } from '../wallet-client';
import { EmojiToken } from './EmojiToken';
import { HiddenValue } from './HiddenValue';
import { QrDisplay } from './QrDisplay';
import { useToast } from './Toast';
import { UnitSwitch } from './UnitSwitch';
import { Button, CopyButton, ErrorText, Field, Input, LoadingPill, Modal, Select, Switch, Textarea } from './ui';

type SentToken = EcashStatus['outbox'][number];
type TokenInspection = EngineResponseMap['ECASH_INSPECT_TOKEN'];

const MEMO_MAX_BYTES = 256;
/** How often to ask whether sent tokens have been claimed while the list is on screen. */
const CHECK_SENT_MS = 30_000;

const SENT_STATE_LABEL: Record<SentToken['state'], string> = {
  outstanding: 'Not claimed yet',
  claimed: 'Claimed',
  reclaimed: 'Taken back',
  spent: 'Already claimed',
};

const SENT_STATE_NOTE: Record<Exclude<SentToken['state'], 'outstanding'>, string> = {
  claimed: 'This token has been claimed.',
  reclaimed: 'You took this token back.',
  spent:
    'This token has been used, but the federation’s reply to your take-back was lost. If it worked, the money is already in your balance. If not, someone else claimed it first.',
};

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function show(grains: bigint | string, unit: DisplayUnit): string {
  return formatScruple(grains, {
    unit,
    showSymbol: true,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });
}

/** One sent token: hand it over, take it back, or clear it from the list. */
function SentTokenView({
  sent,
  walletId,
  unit,
  onStatus,
  onClose,
}: {
  sent: SentToken;
  walletId: string;
  unit: DisplayUnit;
  onStatus: (status: EcashStatus) => void;
  onClose: () => void;
}) {
  const { pushToast } = useToast();
  const [busy, setBusy] = useState<'take-back' | 'remove' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<{ kind: 'take-back' | 'remove'; text: string } | null>(null);
  const [inEmoji, setInEmoji] = useState(false);
  const [emoji, setEmoji] = useState(DEFAULT_TOKEN_EMOJI);

  async function run(kind: 'take-back' | 'remove') {
    setBusy(kind);
    setError(null);
    try {
      if (kind === 'take-back') {
        const res = await walletClient.receiveEcash({ token: sent.token, walletId });
        onStatus(res.status);
        pushToast(
          res.queued ? 'Mill will take it back when the federation answers' : 'Token taken back',
          'success',
        );
      } else {
        onStatus(await walletClient.dismissSentEcash({ id: sent.id, walletId }));
      }
      onClose();
    } catch (err) {
      setError({ kind, text: messageOf(err, 'Something went wrong') });
      setBusy(null);
    }
  }

  const heading = (
    <div className="text-center">
      <p className="font-mono text-lg font-semibold" style={{ color: 'var(--text-strong)' }}>
        {show(sent.amountGrains, unit)}
      </p>
      {sent.memo ? (
        <p className="break-words text-xs" style={{ color: 'var(--text-secondary)' }}>
          {sent.memo}
        </p>
      ) : null}
    </div>
  );

  // Keep the buttons in place while a take-back finishes.
  if (sent.state !== 'outstanding' && busy !== 'take-back') {
    return (
      <div className="space-y-3">
        {heading}
        <p
          className="text-center text-xs leading-relaxed"
          style={{ color: 'var(--text-secondary)' }}
        >
          {SENT_STATE_NOTE[sent.state]}
        </p>
        {error?.kind === 'remove' ? <ErrorText>{error.text}</ErrorText> : null}
        <Button
          variant="secondary"
          size="sm"
          fullWidth
          loading={busy === 'remove'}
          onClick={() => void run('remove')}
        >
          Remove from list
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {heading}
      {inEmoji ? (
        <EmojiToken token={sent.token} emoji={emoji} onEmoji={setEmoji} />
      ) : (
        <>
          <QrDisplay value={sent.token} size={208} label="eCash token QR code" />
          <div
            className="flex items-center justify-between gap-2 rounded-[var(--radius-control)] border px-2.5 py-2"
            style={{ backgroundColor: 'var(--surface-soft)', borderColor: 'var(--border-default)' }}
          >
            <code className="truncate font-mono text-[11px]" style={{ color: 'var(--text-strong)' }}>
              {sent.token}
            </code>
            <CopyButton
              value={sent.token}
              label="Copy token"
              onCopied={() => pushToast('Token copied', 'success')}
            />
          </div>
        </>
      )}
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
          Hide in an emoji
        </span>
        <Switch checked={inEmoji} onChange={setInEmoji} ariaLabel="Hide in an emoji" />
      </div>
      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        {inEmoji
          ? 'Paste the emoji into a post or message. It looks like any other, but whoever claims the eCash inside first keeps it. Until then you can take it back.'
          : 'This token is the money. Whoever claims it first gets it, so give it to one person only. Until then you can take it back.'}
      </p>
      {error ? <ErrorText>{error.text}</ErrorText> : null}
      {confirming ? (
        <div className="space-y-2">
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--warning-text)' }}>
            Only remove it once it has been claimed. If nobody has a copy, the money is lost.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" size="sm" onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busy === 'remove'}
              onClick={() => void run('remove')}
            >
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            size="sm"
            loading={busy === 'take-back'}
            onClick={() => void run('take-back')}
          >
            {busy === 'take-back' ? 'Taking back…' : 'Take back'}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={busy !== null}
            onClick={() => setConfirming(true)}
          >
            Remove from list
          </Button>
        </div>
      )}
    </div>
  );
}

function SendForm({
  federations,
  walletId,
  unit: shownUnit,
  onUnit,
  hideBalances,
  onSent,
}: {
  federations: EcashFederationView[];
  walletId: string;
  unit: DisplayUnit;
  /** Saves the unit as the one Mill shows everywhere. */
  onUnit: (unit: DisplayUnit) => void;
  hideBalances: boolean;
  onSent: (entry: SentToken, status: EcashStatus) => void;
}) {
  const [federationId, setFederationId] = useState(
    () =>
      federations.reduce((best, f) =>
        BigInt(f.unspentGrains) > BigInt(best.unspentGrains) ? f : best,
      ).federationId,
  );
  // Kept here too, so the amount and its unit always change together.
  const [unit, setUnit] = useState(shownUnit);
  const [amount, setAmount] = useState('');
  const [memo, setMemo] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const federation = federations.find((f) => f.federationId === federationId) ?? federations[0]!;
  const fee = BigInt(federation.swapFeeGrains);
  const available = BigInt(federation.unspentGrains);
  const spendable = available > fee ? available - fee : 0n;
  const memoTooLong = new TextEncoder().encode(memo.trim()).length > MEMO_MAX_BYTES;

  const parsed = useMemo((): { grains: bigint | null; error: string | null } => {
    if (!amount.trim()) return { grains: null, error: null };
    try {
      const grains = parseScrupleToGrains(amount, unit);
      if (grains <= 0n) return { grains: null, error: 'Amount must be greater than zero.' };
      // The recipient pays one swap fee to claim, so a smaller token would be worthless.
      if (grains <= fee) return { grains: null, error: 'Too small to cover the claim fee.' };
      if (grains > spendable) return { grains: null, error: 'More than you can send.' };
      return { grains, error: null };
    } catch (err) {
      return { grains: null, error: messageOf(err, 'Invalid amount') };
    }
  }, [amount, unit, fee, spendable]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (parsed.grains === null || memoTooLong) return;
    setSending(true);
    setError(null);
    try {
      const res = await walletClient.sendEcash({
        federationId: federation.federationId,
        amountGrains: parsed.grains.toString(),
        memo: memo.trim() || undefined,
        walletId,
      });
      onSent(res.entry, res.status);
    } catch (err) {
      setError(messageOf(err, 'Could not create the token'));
      setSending(false);
    }
  }

  const otherUnit: DisplayUnit = unit === 'xsl' ? 'grains' : 'xsl';

  return (
    <form className="space-y-3" onSubmit={(e) => void submit(e)}>
      {federations.length > 1 ? (
        <Field label="Federation" htmlFor="ecash-send-federation">
          <Select
            id="ecash-send-federation"
            value={federation.federationId}
            disabled={sending}
            onChange={(e) => setFederationId(e.target.value)}
          >
            {federations.map((f) => (
              <option key={f.federationId} value={f.federationId}>
                {f.threshold} of {f.guardiansTotal} guardians · {f.federationId.slice(0, 8)}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      <Field
        label="Amount"
        htmlFor="ecash-send-amount"
        trailing={
          <UnitSwitch
            unit={unit}
            disabled={sending}
            onChange={(next) => {
              setAmount(convertAmountText(amount, unit, next));
              setUnit(next);
              onUnit(next);
            }}
          />
        }
        hint={
          <span className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span>
              {parsed.grains !== null
                ? `= ${show(parsed.grains, otherUnit)} · fee ${show(fee, 'grains')}`
                : `Fee ${show(fee, 'grains')}`}
            </span>
            <button
              type="button"
              disabled={sending || spendable === 0n}
              onClick={() => setAmount(formatScruple(spendable, { unit, showSymbol: false }))}
              className="mill-tactile inline-flex items-baseline gap-1.5 font-medium cursor-pointer hover:underline"
              style={{ color: 'var(--accent-strong)' }}
            >
              Send all
              <HiddenValue hidden={hideBalances} size="sm" grains={3}>
                <span className="font-mono">{show(spendable, unit)}</span>
              </HiddenValue>
            </button>
          </span>
        }
      >
        <Input
          id="ecash-send-amount"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value);
            setError(null);
          }}
          inputMode={unit === 'xsl' ? 'decimal' : 'numeric'}
          autoComplete="off"
          className="font-mono"
          disabled={sending}
          hasError={Boolean(parsed.error)}
        />
      </Field>
      {parsed.error ? <ErrorText>{parsed.error}</ErrorText> : null}
      <Field label="Note (optional)" htmlFor="ecash-send-memo" hint="The recipient can read this.">
        <Input
          id="ecash-send-memo"
          value={memo}
          onChange={(e) => setMemo(e.target.value)}
          autoComplete="off"
          disabled={sending}
          hasError={memoTooLong}
        />
      </Field>
      {memoTooLong ? <ErrorText>Shorten the note.</ErrorText> : null}
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button
        type="submit"
        fullWidth
        loading={sending}
        disabled={parsed.grains === null || memoTooLong}
      >
        {sending ? 'Creating token…' : 'Create token'}
      </Button>
      {sending ? (
        <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
          This can take a minute. If you close this, the token will be waiting under Sent.
        </p>
      ) : null}
    </form>
  );
}

function ReceiveForm({
  token,
  onToken,
  walletId,
  unit,
  onReceived,
  onJoin,
}: {
  token: string;
  onToken: (token: string) => void;
  walletId: string;
  unit: DisplayUnit;
  onReceived: (status: EcashStatus) => void;
  onJoin: (federation: { url: string; federationId: string }) => void;
}) {
  const { pushToast } = useToast();
  const [seen, setSeen] = useState<TokenInspection | null>(null);
  const [claimed, setClaimed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onTokenRef = useRef(onToken);
  onTokenRef.current = onToken;

  // The scanner tab leaves the token here, picked up when the panel gets focus back.
  useEffect(() => {
    const claim = () =>
      void claimScannedSecret('ecash-token')
        .then((scanned) => {
          if (scanned) onTokenRef.current(scanned);
        })
        .catch(() => undefined);
    claim();
    window.addEventListener('focus', claim);
    return () => window.removeEventListener('focus', claim);
  }, []);

  useEffect(() => {
    setSeen(null);
    setClaimed(false);
    setError(null);
    setChecking(false);
    if (!token.trim()) return;
    if (findScashTokens(token).length === 0) {
      setError('There’s no eCash token in that.');
      return;
    }
    let stale = false;
    setChecking(true);
    walletClient
      .inspectEcashToken({ token, walletId })
      .then(
        (res) => {
          if (stale) return;
          setSeen(res);
          if (!res.joined) return;
          // Only saves a wasted try, so claiming doesn't wait for it.
          walletClient
            .isEcashTokenClaimed({ token: res.token, walletId })
            .then((answer) => {
              if (!stale && answer.claimed) setClaimed(true);
            })
            .catch(() => undefined);
        },
        (err: unknown) => {
          if (!stale) setError(messageOf(err, 'Mill can’t read this token'));
        },
      )
      .finally(() => {
        if (!stale) setChecking(false);
      });
    return () => {
      stale = true;
    };
  }, [token, walletId]);

  async function claim() {
    if (!seen) return;
    setClaiming(true);
    setError(null);
    try {
      const res = await walletClient.receiveEcash({ token: seen.token, walletId });
      pushToast(
        res.queued || !res.receivedGrains
          ? 'The federation didn’t answer. Mill saved the token and will keep trying.'
          : `Received ${show(res.receivedGrains, unit)}`,
        res.queued ? 'info' : 'success',
      );
      onReceived(res.status);
    } catch (err) {
      setError(messageOf(err, 'Could not claim the token'));
      setClaiming(false);
    }
  }

  return (
    <div className="space-y-3">
      <Field label="eCash token" htmlFor="ecash-receive-token">
        <Textarea
          id="ecash-receive-token"
          rows={4}
          value={token}
          placeholder="scashA… or an emoji with eCash in it"
          spellCheck={false}
          autoComplete="off"
          disabled={claiming}
          onChange={(e) => onToken(e.target.value)}
          className="font-mono text-[11px]"
        />
      </Field>
      {!token ? (
        <Button
          variant="secondary"
          size="sm"
          fullWidth
          onClick={() => void openScannerTab('ecash-token')}
        >
          <ScanLine className="h-3.5 w-3.5" />
          <span>Scan QR</span>
        </Button>
      ) : null}
      {checking ? <LoadingPill label="Reading token…" /> : null}
      {seen ? (
        <div className="space-y-1 text-center">
          <p className="font-mono text-lg font-semibold" style={{ color: 'var(--text-strong)' }}>
            {show(seen.totalGrains, unit)}
          </p>
          {seen.memo ? (
            <p className="break-words text-xs" style={{ color: 'var(--text-secondary)' }}>
              {seen.memo}
            </p>
          ) : null}
        </div>
      ) : null}
      {seen?.locked ? (
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          This token is locked to one person’s key. It only works if that key is this wallet’s.
        </p>
      ) : null}
      {error ? (
        <ErrorText>{error}</ErrorText>
      ) : claimed && !claiming ? (
        <ErrorText>This token was already claimed.</ErrorText>
      ) : null}
      {seen && !seen.joined ? (
        <>
          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            It comes from a federation you haven’t joined. Look at its guardians and join before
            you claim it.
          </p>
          <Button
            fullWidth
            onClick={() => onJoin({ url: seen.gatewayUrl, federationId: seen.federationId })}
          >
            See federation
          </Button>
        </>
      ) : (
        <Button fullWidth loading={claiming} disabled={!seen || claimed} onClick={() => void claim()}>
          {claiming ? 'Claiming…' : 'Claim'}
        </Button>
      )}
      {seen?.joined && !claiming && !claimed ? (
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-subtle)' }}>
          Claiming takes a small federation fee. The money isn’t yours until you claim it.
        </p>
      ) : null}
    </div>
  );
}

function ListRow({
  title,
  detail,
  amount,
  hidden,
  onClick,
}: {
  title: string;
  detail: string;
  amount?: string;
  hidden: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="min-w-0">
        <span
          className="block truncate text-xs font-medium"
          style={{ color: 'var(--text-strong)' }}
        >
          {title}
        </span>
        <span className="block text-[11px]" style={{ color: 'var(--text-subtle)' }}>
          {detail}
        </span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {amount ? (
          <HiddenValue hidden={hidden} size="sm" grains={3}>
            <span className="font-mono text-xs" style={{ color: 'var(--telemetry-fg)' }}>
              {amount}
            </span>
          </HiddenValue>
        ) : null}
        {onClick ? (
          <ChevronRight className="h-3.5 w-3.5" style={{ color: 'var(--text-subtle)' }} />
        ) : null}
      </span>
    </>
  );
  const className =
    'flex w-full items-center justify-between gap-3 border-b py-2.5 text-left last:border-b-0';
  const style = { borderColor: 'var(--divider)' };
  return onClick ? (
    <button type="button" onClick={onClick} className={`${className} cursor-pointer`} style={style}>
      {body}
    </button>
  ) : (
    <div className={className} style={style}>
      {body}
    </div>
  );
}

/** Short enough to share a line with a token's status at 320px. */
function when(ms: number): string {
  const date = new Date(ms);
  const thisYear = date.getFullYear() === new Date().getFullYear();
  return date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    year: thisYear ? undefined : '2-digit',
  });
}

export type EcashDialog = 'send' | 'receive' | null;

export function EcashActions({
  canSend,
  onOpen,
}: {
  canSend: boolean;
  onOpen: (dialog: EcashDialog) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      <Button disabled={!canSend} onClick={() => onOpen('send')}>
        <ArrowUpRight className="h-3.5 w-3.5" />
        <span>Send</span>
      </Button>
      <Button variant="secondary" onClick={() => onOpen('receive')}>
        <ArrowDownLeft className="h-3.5 w-3.5" />
        <span>Receive</span>
      </Button>
    </div>
  );
}

/** Sent tokens and anything unfinished, plus the Send and Receive dialogs. */
export function EcashTransfers({
  cash,
  walletId,
  unit,
  onUnit,
  hideBalances,
  dialog,
  onDialog,
  token,
  onToken,
  onStatus,
  onJoin,
}: {
  cash: EcashStatus;
  walletId: string;
  unit: DisplayUnit;
  onUnit: (unit: DisplayUnit) => void;
  hideBalances: boolean;
  dialog: EcashDialog;
  onDialog: (dialog: EcashDialog) => void;
  /** Text in the Receive box. Kept by the screen so it survives joining a federation. */
  token: string;
  onToken: (token: string) => void;
  onStatus: (status: EcashStatus) => void;
  onJoin: (federation: { url: string; federationId: string }) => void;
}) {
  const [sent, setSent] = useState<SentToken | null>(null);
  // Kept while the dialog fades out, so it doesn't turn into a different one.
  const [sentShown, setSentShown] = useState<SentToken | null>(null);
  const openSent = (entry: SentToken) => {
    setSentShown(entry);
    setSent(entry);
  };
  const shownNow = cash.outbox.find((o) => o.id === sentShown?.id) ?? sentShown;

  // Learn of claims while this is on screen. A change arrives as a new status.
  const awaitingClaim = cash.outbox.some((o) => o.state === 'outstanding');
  useEffect(() => {
    if (!awaitingClaim) return;
    let checking = false;
    const check = () => {
      if (checking || document.visibilityState === 'hidden') return;
      checking = true;
      walletClient
        .checkSentEcash(walletId)
        .catch(() => undefined)
        .finally(() => {
          checking = false;
        });
    };
    check();
    const timer = window.setInterval(check, CHECK_SENT_MS);
    document.addEventListener('visibilitychange', check);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
    };
  }, [awaitingClaim, walletId]);

  return (
    <>
      {cash.pendingSends.length + cash.inbox.length > 0 ? (
        <section>
          <h2 className="mill-section-title">Waiting for the federation</h2>
          {cash.pendingSends.map((p) => (
            <ListRow
              key={p.id}
              title={p.memo || 'Sending'}
              detail="Mill keeps trying. Don’t send it again."
              amount={show(p.amountGrains, unit)}
              hidden={hideBalances}
            />
          ))}
          {cash.inbox.map((entry) => (
            <ListRow
              key={entry.id}
              title="Claiming a token"
              detail="Mill keeps trying."
              hidden={hideBalances}
            />
          ))}
        </section>
      ) : null}

      {cash.outbox.length > 0 ? (
        <section>
          <h2 className="mill-section-title">Sent</h2>
          {[...cash.outbox].reverse().map((entry) => (
            <ListRow
              key={entry.id}
              title={entry.memo || 'eCash token'}
              detail={`${SENT_STATE_LABEL[entry.state]} · ${when(entry.createdAt)}`}
              amount={show(entry.amountGrains, unit)}
              hidden={hideBalances}
              onClick={() => openSent(entry)}
            />
          ))}
        </section>
      ) : null}

      <Modal open={dialog === 'send'} title="Send eCash" onClose={() => onDialog(null)}>
        {cash.federations.length > 0 ? (
          <SendForm
            federations={cash.federations}
            walletId={walletId}
            unit={unit}
            onUnit={onUnit}
            hideBalances={hideBalances}
            onSent={(entry, status) => {
              onStatus(status);
              onDialog(null);
              openSent(entry);
            }}
          />
        ) : null}
      </Modal>

      <Modal open={dialog === 'receive'} title="Receive eCash" onClose={() => onDialog(null)}>
        <ReceiveForm
          token={token}
          onToken={onToken}
          walletId={walletId}
          unit={unit}
          onReceived={(status) => {
            onStatus(status);
            onToken('');
            onDialog(null);
          }}
          onJoin={onJoin}
        />
      </Modal>

      <Modal open={sent !== null} title="eCash token" onClose={() => setSent(null)}>
        {shownNow ? (
          <SentTokenView
            key={shownNow.id}
            sent={shownNow}
            walletId={walletId}
            unit={unit}
            onStatus={onStatus}
            onClose={() => setSent(null)}
          />
        ) : null}
      </Modal>
    </>
  );
}
