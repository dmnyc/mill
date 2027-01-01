import { ChevronDown, RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import {
  normalizeGatewayUrl,
  originPatternFor,
  type FederationPreview,
} from '../../ecash/federation-preview';
import { KNOWN_FEDERATIONS, type KnownFederation } from '../../ecash/known-federations';
import type {
  EcashFederationView,
  EcashStatus,
  EngineStatusSnapshot,
} from '../../engine/protocol';
import { formatScruple, XSL_GLYPH, XSL_TICKER, type DisplayUnit } from '../../lib/amount';
import { requestHostPermissions } from '../../lib/ext';
import { EcashActions, EcashTransfers, type EcashDialog } from '../components/EcashTransfer';
import { HiddenValue } from '../components/HiddenValue';
import { useToast } from '../components/Toast';
import {
  Button,
  ErrorText,
  Field,
  InlineCopyText,
  Input,
  LoadingPill,
  TelemetryNumber,
} from '../components/ui';
import { useEcashStatus } from '../use-ecash-status';
import { walletClient } from '../wallet-client';

interface Review {
  preview: FederationPreview;
  /** The URL that answered, used again for the join. */
  url: string;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

function shortHex(hex: string): string {
  return hex.length > 20 ? `${hex.slice(0, 8)}…${hex.slice(-8)}` : hex;
}

function messageOf(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message : fallback;
}

function amountParts(grains: string, unit: DisplayUnit): { value: string; unit: string } {
  const value = formatScruple(grains, {
    unit,
    showSymbol: false,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });
  return unit === 'xsl'
    ? { value: `${XSL_GLYPH} ${value}`, unit: XSL_TICKER }
    : { value, unit: BigInt(grains) === 1n ? 'grain' : 'grains' };
}

function GuardianList({ guardians }: { guardians: Array<{ name: string; url: string }> }) {
  return (
    <ul className="space-y-1">
      {guardians.map((g) => (
        <li key={`${g.name}|${g.url}`} className="flex items-baseline justify-between gap-3 text-[11px]">
          <span className="min-w-0 truncate font-medium" style={{ color: 'var(--text-strong)' }}>
            {g.name}
          </span>
          <span
            className="min-w-0 truncate font-mono text-[10px]"
            style={{ color: 'var(--text-subtle)' }}
            title={g.url}
          >
            {hostOf(g.url)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 text-[11px]">
      <span style={{ color: 'var(--text-subtle)' }}>{label}</span>
      <span className="min-w-0" style={{ color: 'var(--text-strong)' }}>
        {children}
      </span>
    </div>
  );
}

/** Find a federation, review its guardians, then join. Each browser prompt gets its own click. */
function JoinFederation({
  network,
  walletId,
  joinedIds,
  fromToken,
  onJoined,
}: {
  network: string;
  walletId: string;
  joinedIds: string[];
  /** The federation behind a token the user wants to claim. */
  fromToken?: { url: string; federationId: string } | null;
  onJoined: (status: EcashStatus) => void;
}) {
  const { pushToast } = useToast();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState<'review' | 'join' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);

  const suggestion = fromToken
    ? undefined
    : KNOWN_FEDERATIONS.find(
        (f) => f.network === network && !joinedIds.includes(f.federationId),
      );

  // The permission request has to be the first thing a click does, so these handlers start
  // it before awaiting anything else.
  async function loadReview(urls: string[], access: Promise<boolean>, expectedFederationId?: string) {
    setError(null);
    setBusy('review');
    try {
      if (!(await access)) {
        throw new Error('Mill needs your browser’s permission to contact this federation.');
      }
      let lastError: unknown;
      for (const candidate of urls) {
        try {
          const preview = await walletClient.previewEcashFederation({
            url: candidate,
            expectedFederationId,
          });
          setReview({ preview, url: candidate });
          return;
        } catch (err) {
          lastError = err;
        }
      }
      throw lastError;
    } catch (err) {
      setError(messageOf(err, 'Could not reach the federation'));
    } finally {
      setBusy(null);
    }
  }

  function reviewSuggestion(known: KnownFederation) {
    const urls = known.guardians.map((g) => g.url);
    void loadReview(urls, requestHostPermissions(urls.map(originPatternFor)), known.federationId);
  }

  function reviewTokenFederation(source: { url: string; federationId: string }) {
    const known = KNOWN_FEDERATIONS.find((f) => f.federationId === source.federationId);
    if (known) return reviewSuggestion(known);
    let gateway: string;
    try {
      gateway = normalizeGatewayUrl(source.url);
    } catch (err) {
      setError(messageOf(err, 'This token has an invalid federation URL'));
      return;
    }
    void loadReview(
      [gateway],
      requestHostPermissions([originPatternFor(gateway)]),
      source.federationId,
    );
  }

  function reviewUrl(e: FormEvent) {
    e.preventDefault();
    let gateway: string;
    try {
      gateway = normalizeGatewayUrl(url);
    } catch (err) {
      setError(messageOf(err, 'Enter a valid federation URL'));
      return;
    }
    void loadReview([gateway], requestHostPermissions([originPatternFor(gateway)]));
  }

  async function join({ preview, url: gateway }: Review) {
    const access = requestHostPermissions(preview.originPatterns);
    setError(null);
    setBusy('join');
    try {
      if (!(await access)) {
        throw new Error('Mill needs your browser’s permission to contact every guardian.');
      }
      const res = await walletClient.joinEcashFederation({
        url: gateway,
        expectedFederationId: preview.federationId,
        walletId,
      });
      pushToast('Federation joined', 'success');
      onJoined(res.status);
    } catch (err) {
      setError(messageOf(err, 'Could not join the federation'));
      setBusy(null);
    }
  }

  if (review) {
    const { preview } = review;
    const alreadyJoined = joinedIds.includes(preview.federationId);
    return (
      <section className="mill-hero space-y-3 p-4">
        <h2 className="mill-section-title">Review federation</h2>
        <div className="space-y-1.5">
          <DetailRow label="Approval">
            {preview.threshold} of {preview.guardiansTotal} guardians
          </DetailRow>
          <DetailRow label="Network">{preview.network}</DetailRow>
          <DetailRow label="Swap fee">
            {preview.swapFeeGrains} {preview.swapFeeGrains === '1' ? 'grain' : 'grains'}
          </DetailRow>
          <DetailRow label="Federation ID">
            <InlineCopyText
              value={preview.federationId}
              display={shortHex(preview.federationId)}
              label="Copy federation ID"
              onCopied={() => pushToast('Federation ID copied', 'success')}
            />
          </DetailRow>
        </div>
        <div className="border-t pt-3" style={{ borderColor: 'var(--divider)' }}>
          <GuardianList guardians={preview.guardians} />
        </div>
        <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          The guardians hold the coins behind eCash, not you. If {preview.threshold} of them worked
          together, they could take the money. Keep only small amounts here.
        </p>
        {error ? <ErrorText>{error}</ErrorText> : null}
        {alreadyJoined ? (
          <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
            You’ve already joined this federation.
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={busy !== null}
            onClick={() => {
              setReview(null);
              setError(null);
            }}
          >
            Back
          </Button>
          <Button
            size="sm"
            loading={busy === 'join'}
            disabled={alreadyJoined}
            onClick={() => void join(review)}
          >
            {busy === 'join' ? 'Joining…' : 'Join federation'}
          </Button>
        </div>
      </section>
    );
  }

  if (fromToken) {
    return (
      <section className="mill-hero space-y-3 p-4">
        <div>
          <h2 className="mill-section-title">The token’s federation</h2>
          <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
            {hostOf(fromToken.url)} issued this token. Your browser will ask to let Mill contact it.
            You’ll see its guardians before you join.
          </p>
        </div>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          size="sm"
          loading={busy === 'review'}
          onClick={() => reviewTokenFederation(fromToken)}
        >
          Review federation
        </Button>
      </section>
    );
  }

  return (
    <div className="space-y-4">
      {suggestion ? (
        <section className="mill-hero space-y-3 p-4">
          <div>
            <h2 className="mill-section-title">Suggested federation</h2>
            <p className="mt-1 text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              Run by {suggestion.guardians.length} guardians. Any payment needs{' '}
              {suggestion.threshold} of them. Your browser will ask to let Mill contact these sites.
            </p>
          </div>
          <GuardianList guardians={suggestion.guardians} />
          <Button
            size="sm"
            loading={busy === 'review' && !url}
            disabled={busy !== null}
            onClick={() => reviewSuggestion(suggestion)}
          >
            Review federation
          </Button>
        </section>
      ) : null}

      <form onSubmit={reviewUrl} className="space-y-3">
        <Field
          label={suggestion ? 'Or use another federation' : 'Federation URL'}
          htmlFor="ecash-federation-url"
          hint="You’ll see its guardians before you join."
        >
          <Input
            id="ecash-federation-url"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
          />
        </Field>
        <Button
          type="submit"
          variant="secondary"
          size="sm"
          loading={busy === 'review' && Boolean(url)}
          disabled={!url.trim() || busy !== null}
        >
          Review
        </Button>
        {error ? <ErrorText>{error}</ErrorText> : null}
      </form>
    </div>
  );
}

function FederationSection({
  federation,
  walletId,
  unit,
  hideBalances,
  showBalance,
}: {
  federation: EcashFederationView;
  walletId: string;
  unit: DisplayUnit;
  hideBalances: boolean;
  showBalance: boolean;
}) {
  const { pushToast } = useToast();
  const [open, setOpen] = useState(false);
  const [tipKey, setTipKey] = useState<string | null>(null);
  const [tipKeyError, setTipKeyError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || tipKey) return;
    let stale = false;
    setTipKeyError(null);
    walletClient.getEcashTipKey(walletId).then(
      (res) => {
        if (!stale) setTipKey(res.pubkeyHex);
      },
      (err: unknown) => {
        if (!stale) setTipKeyError(messageOf(err, 'Unavailable'));
      },
    );
    return () => {
      stale = true;
    };
  }, [open, tipKey, walletId]);

  const balance = amountParts(federation.unspentGrains, unit);

  return (
    <section className="border-b" style={{ borderColor: 'var(--divider)' }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 py-3 text-left cursor-pointer"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--accent-strong)' }} />
          <span className="min-w-0">
            <span className="block text-xs font-semibold" style={{ color: 'var(--text-strong)' }}>
              {federation.threshold} of {federation.guardiansTotal} guardians
            </span>
            <span className="block font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
              {shortHex(federation.federationId)}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {showBalance ? (
            <HiddenValue hidden={hideBalances} size="sm" grains={3}>
              <TelemetryNumber size="sm" value={balance.value} unit={balance.unit} />
            </HiddenValue>
          ) : null}
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
            style={{ color: 'var(--text-subtle)' }}
          />
        </span>
      </button>

      {federation.refreshError ? (
        <div className="space-y-0.5 pb-3">
          <ErrorText>Couldn’t check this federation. {federation.refreshError}</ErrorText>
          <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
            {federation.refreshedAt
              ? 'The balance shown may be out of date.'
              : 'The balance shown may be missing money you already have.'}
          </p>
        </div>
      ) : null}

      <div className="mill-collapse" data-open={open ? 'true' : 'false'}>
        <div className="mill-collapse-inner">
          <div className="space-y-3 pb-3">
            <GuardianList guardians={federation.guardians} />
            <div className="space-y-1.5">
              <DetailRow label="Federation ID">
                <InlineCopyText
                  value={federation.federationId}
                  display={shortHex(federation.federationId)}
                  label="Copy federation ID"
                  onCopied={() => pushToast('Federation ID copied', 'success')}
                />
              </DetailRow>
              <DetailRow label="Tip key">
                {tipKey ? (
                  <InlineCopyText
                    value={tipKey}
                    display={shortHex(tipKey)}
                    label="Copy tip key"
                    onCopied={() => pushToast('Tip key copied', 'success')}
                  />
                ) : (
                  (tipKeyError ?? 'Loading…')
                )}
              </DetailRow>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

export interface EcashScreenProps {
  status: EngineStatusSnapshot;
  onUnit: (unit: DisplayUnit) => void;
}

export function EcashScreen({ status, onUnit }: EcashScreenProps) {
  const { metadata, activeWallet } = status;
  const walletId = activeWallet?.id ?? null;
  const { cash, error, setError, load, refresh, accept, refreshing } = useEcashStatus(walletId);
  const [adding, setAdding] = useState(false);
  const [dialog, setDialog] = useState<EcashDialog>(null);
  const [token, setToken] = useState('');
  const [fromToken, setFromToken] = useState<{ url: string; federationId: string } | null>(null);

  if (!walletId) return null;
  if (!cash) {
    return error ? (
      <div className="space-y-3">
        <ErrorText>{error}</ErrorText>
        <Button variant="secondary" size="sm" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    ) : (
      <div className="flex justify-center py-8">
        <LoadingPill label="Loading eCash…" />
      </div>
    );
  }

  const { federations } = cash;
  const join = (
    <JoinFederation
      network={metadata.network}
      walletId={walletId}
      joinedIds={federations.map((f) => f.federationId.toLowerCase())}
      key={fromToken?.federationId ?? 'any'}
      fromToken={fromToken}
      onJoined={(next) => {
        accept(next);
        setAdding(false);
        setFromToken(null);
        // Back to the token that led here.
        if (fromToken) setDialog('receive');
      }}
    />
  );
  const transfers = (
    <EcashTransfers
      cash={cash}
      walletId={walletId}
      unit={metadata.unit}
      onUnit={onUnit}
      hideBalances={metadata.hideBalances}
      dialog={dialog}
      onDialog={setDialog}
      token={token}
      onToken={setToken}
      onStatus={accept}
      onJoin={(federation) => {
        setDialog(null);
        setFromToken(federation);
        setAdding(true);
      }}
    />
  );
  const cancelToken = (
    <Button
      variant="ghost"
      size="sm"
      onClick={() => {
        setFromToken(null);
        setAdding(false);
      }}
    >
      Not now
    </Button>
  );

  if (federations.length === 0) {
    return (
      <div className="space-y-4">
        <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
          Private, instant money issued by a group of guardians. Join a federation to see any
          eCash this wallet’s recovery phrase already holds.
        </p>
        {join}
        {fromToken ? (
          cancelToken
        ) : (
          <Button variant="ghost" size="sm" onClick={() => setDialog('receive')}>
            I have a token to claim
          </Button>
        )}
        {transfers}
      </div>
    );
  }

  const total = amountParts(cash.totalUnspentGrains, metadata.unit);
  // The total is only as fresh as its least recently checked federation.
  const checkedTimes = federations.map((f) => f.refreshedAt);
  const checkedAt = checkedTimes.includes(null) ? null : Math.min(...(checkedTimes as number[]));

  function handleRefresh() {
    // Usually already granted. Asking again covers access removed in the browser's settings.
    const origins = new Set(
      federations.flatMap((f) => [...f.gatewayUrls, ...f.guardians.map((g) => g.url)]),
    );
    const access = requestHostPermissions([...origins].map(originPatternFor));
    void access.then((granted) => {
      if (granted) return refresh(false);
      setError('Mill needs your browser’s permission to contact the guardians.');
      return undefined;
    });
  }

  return (
    <div className="space-y-4">
      <section className="mill-hero space-y-3 p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="mill-section-title">Balance</h2>
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            loading={refreshing}
            onClick={handleRefresh}
          >
            {!refreshing ? <RefreshCw className="h-3 w-3" /> : null}
            <span>Refresh</span>
          </Button>
        </div>
        <div className="overflow-x-auto">
          <HiddenValue hidden={metadata.hideBalances} size="lg" grains={4}>
            <TelemetryNumber size="xl" value={total.value} unit={total.unit} />
          </HiddenValue>
        </div>
        <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
          {refreshing
            ? 'Checking with the guardians…'
            : checkedAt
              ? `Checked ${new Date(checkedAt).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`
              : 'Not fully checked yet'}
        </p>
        {error ? <ErrorText>{error}</ErrorText> : null}
        <EcashActions canSend={BigInt(cash.totalUnspentGrains) > 0n} onOpen={setDialog} />
      </section>

      {fromToken ? (
        <>
          {join}
          {cancelToken}
        </>
      ) : null}

      {transfers}

      <div className="border-t" style={{ borderColor: 'var(--divider)' }}>
        {federations.map((f) => (
          <FederationSection
            key={f.federationId}
            federation={f}
            walletId={walletId}
            unit={metadata.unit}
            hideBalances={metadata.hideBalances}
            showBalance={federations.length > 1}
          />
        ))}
      </div>

      <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
        If you use this recovery phrase in another app too, use one app at a time, and refresh here
        after using it there.
      </p>

      {fromToken ? null : adding ? (
        join
      ) : (
        <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
          Join another federation
        </Button>
      )}
    </div>
  );
}
