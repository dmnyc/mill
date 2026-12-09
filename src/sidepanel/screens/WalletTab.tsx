import { ArrowUpRight, QrCode, ScanLine } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useMemo, useState } from 'react';
import type { EngineStatusSnapshot } from '../../engine/protocol';
import {
  formatScruple,
  parseScrupleToGrains,
  XSL_GLYPH,
  XSL_TICKER,
  type DisplayUnit,
} from '../../lib/amount';
import { openScannerTab } from '../../lib/ext';
import { HiddenValue } from '../components/HiddenValue';
import { useToast } from '../components/Toast';
import {
  Button,
  Card,
  CopyButton,
  ErrorText,
  Field,
  Input,
  Modal,
  TelemetryNumber,
} from '../components/ui';

export interface WalletTabProps {
  status: EngineStatusSnapshot;
  onToggleUnit: (unit: DisplayUnit) => void;
}

function readComputedToken(token: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  const val = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  return val || fallback;
}

export function WalletTab({ status, onToggleUnit }: WalletTabProps) {
  const { pushToast } = useToast();
  const [receiveOpen, setReceiveOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendAmount, setSendAmount] = useState('');

  const { metadata, activeWallet } = status;
  const balanceGrains = activeWallet?.balanceGrains ?? '0';
  const unit = metadata.unit;
  const primaryAddress = activeWallet?.primaryAddress ?? '';

  const formattedPrimary = formatScruple(balanceGrains, {
    unit,
    showSymbol: false,
    minDecimals: unit === 'xsl' ? 2 : 0,
  });

  const formattedSecondary = formatScruple(balanceGrains, {
    unit: unit === 'xsl' ? 'grains' : 'xsl',
    showSymbol: true,
    minDecimals: 2,
  });

  const qrColors = useMemo(() => {
    void metadata.theme;
    return {
      bg: readComputedToken('--surface-card', 'transparent'),
      fg: readComputedToken('--text-strong', 'currentColor'),
    };
  }, [metadata.theme]);

  const parsedSendPreview = useMemo(() => {
    if (!sendAmount.trim()) return { grains: null as bigint | null, error: null as string | null };
    try {
      const grains = parseScrupleToGrains(sendAmount, unit);
      if (grains < 0n) {
        return { grains: null, error: 'Amount must be non-negative.' };
      }
      return { grains, error: null };
    } catch (err) {
      return {
        grains: null,
        error: err instanceof Error ? err.message : 'Invalid amount',
      };
    }
  }, [sendAmount, unit]);

  const nextUnit: DisplayUnit = unit === 'xsl' ? 'grains' : 'xsl';

  return (
    <div className="space-y-3">
      <Card className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--text-subtle)' }}>
              {activeWallet?.name ?? 'Scruple Wallet'}
            </p>
            <div className="mt-1 flex items-baseline gap-1.5">
              <HiddenValue hidden={metadata.hideBalances} size="lg" stalks={5}>
                <TelemetryNumber
                  size="xl"
                  value={unit === 'xsl' ? `${XSL_GLYPH} ${formattedPrimary}` : formattedPrimary}
                  unit={unit === 'xsl' ? XSL_TICKER : 'grains'}
                />
              </HiddenValue>
            </div>
            <div className="mt-1 text-[11px]" style={{ color: 'var(--text-subtle)' }}>
              <HiddenValue hidden={metadata.hideBalances} size="sm" stalks={3}>
                <span className="font-mono">{formattedSecondary}</span>
              </HiddenValue>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onToggleUnit(nextUnit)}
            className="shrink-0 rounded-lg border px-2 py-1 font-mono text-[10px] font-medium cursor-pointer transition-colors"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-secondary)',
            }}
            title="Switch display unit (1 ℈ = 100,000,000 grains)"
          >
            {unit === 'xsl' ? '℈ XSL ⇄ grains' : 'grains ⇄ ℈ XSL'}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <Button variant="primary" size="md" onClick={() => setReceiveOpen(true)}>
            <QrCode className="h-3.5 w-3.5" />
            <span>Receive</span>
          </Button>
          <Button variant="secondary" size="md" onClick={() => setSendOpen(true)}>
            <ArrowUpRight className="h-3.5 w-3.5" />
            <span>Send</span>
          </Button>
          <Button
            variant="secondary"
            size="md"
            onClick={() => {
              void openScannerTab();
            }}
          >
            <ScanLine className="h-3.5 w-3.5" />
            <span>Scan</span>
          </Button>
        </div>
      </Card>

      <Card className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span
            className="text-[11px] font-medium uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Primary Address
          </span>
          <span
            className="rounded px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              backgroundColor: 'var(--accent-soft)',
              color: 'var(--accent-strong)',
            }}
          >
            {activeWallet?.derivationScheme ?? 'scruple-hd-v1'}
          </span>
        </div>

        <div
          className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2"
          style={{
            backgroundColor: 'var(--surface-soft)',
            borderColor: 'var(--border-default)',
          }}
        >
          <code
            className="truncate text-[11px] font-mono"
            style={{ color: 'var(--text-strong)' }}
          >
            {primaryAddress || 'No address derived'}
          </code>
          {primaryAddress ? (
            <CopyButton
              value={primaryAddress}
              label="Copy address"
              compact
              onCopied={() => pushToast('Address copied', 'success')}
            />
          ) : null}
        </div>

        <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
          Phase 0 scaffold address. Phase 1 activates deterministic post-quantum SQIsign derivation via{' '}
          <code className="font-mono">crates/scruple-wasm</code>.
        </p>
      </Card>

      <Card className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span
            className="text-[11px] font-medium uppercase tracking-wide"
            style={{ color: 'var(--text-secondary)' }}
          >
            Recent Activity
          </span>
          <span className="font-mono text-[10px]" style={{ color: 'var(--text-subtle)' }}>
            0 txs
          </span>
        </div>
        <p className="py-3 text-center text-xs" style={{ color: 'var(--text-subtle)' }}>
          Connect a Scruple node in Phase 2 to sync UTXOs and transaction history.
        </p>
      </Card>

      <Modal open={receiveOpen} title="Receive Scruple (℈ XSL)" onClose={() => setReceiveOpen(false)}>
        <div className="flex flex-col items-center gap-3 py-1">
          <div
            className="rounded-xl border p-3"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-default)',
            }}
          >
            <QRCodeSVG
              value={primaryAddress || 'scruple:'}
              size={168}
              bgColor={qrColors.bg}
              fgColor={qrColors.fg}
              level="M"
            />
          </div>
          <code
            className="w-full break-all rounded-xl border p-2.5 text-center font-mono text-[11px]"
            style={{
              backgroundColor: 'var(--surface-soft)',
              borderColor: 'var(--border-default)',
              color: 'var(--text-strong)',
            }}
          >
            {primaryAddress}
          </code>
          <CopyButton
            value={primaryAddress}
            label="Copy Bech32m Address"
            onCopied={() => pushToast('Address copied to clipboard', 'success')}
          />
        </div>
      </Modal>

      <Modal open={sendOpen} title="Send Scruple (Phase 2 RPC)" onClose={() => setSendOpen(false)}>
        <div className="space-y-3">
          <Field
            label={`Exact Amount Preview (${unit === 'xsl' ? '℈ XSL' : 'grains'})`}
            htmlFor="mill-send-preview"
            hint="1 ℈ = 100,000,000 grains (exact BigInt math, zero float drift)"
          >
            <Input
              id="mill-send-preview"
              value={sendAmount}
              onChange={(e) => setSendAmount(e.target.value)}
              placeholder={unit === 'xsl' ? '1.25000000' : '125000000'}
              className="font-mono"
              hasError={Boolean(parsedSendPreview.error)}
            />
          </Field>

          {parsedSendPreview.error ? <ErrorText>{parsedSendPreview.error}</ErrorText> : null}

          {parsedSendPreview.grains !== null ? (
            <div
              className="rounded-xl border p-2.5 space-y-1 text-xs font-mono"
              style={{
                backgroundColor: 'var(--surface-soft)',
                borderColor: 'var(--border-default)',
              }}
            >
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-subtle)' }}>XSL</span>
                <span style={{ color: 'var(--telemetry-fg)' }}>
                  {formatScruple(parsedSendPreview.grains, { unit: 'xsl' })}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--text-subtle)' }}>Grains</span>
                <span style={{ color: 'var(--text-strong)' }}>
                  {formatScruple(parsedSendPreview.grains, { unit: 'grains' })}
                </span>
              </div>
            </div>
          ) : null}

          <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
            Transaction signing and broadcasting activate once SQIsign WASM (Phase 1) and Scruple
            JSON-RPC (Phase 2) are wired.
          </p>

          <div className="flex justify-end">
            <Button variant="secondary" size="sm" onClick={() => setSendOpen(false)}>
              Done
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
