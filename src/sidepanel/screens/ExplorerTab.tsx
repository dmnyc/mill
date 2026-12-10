import {
  ChevronRight,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Server,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import type { EngineStatusSnapshot, NodeStatusSnapshot } from '../../engine/protocol';
import { formatScruple } from '../../lib/amount';
import { useToast } from '../components/Toast';
import {
  Button,
  IconButton,
  InlineCopyText,
  Input,
  StatusDot,
  type StatusTone,
} from '../components/ui';
import { walletClient } from '../wallet-client';

const EXPLORER_BASE_URL = 'https://explorer.scruple.money';
const FULL_NODE_DOWNLOAD_URL = 'https://github.com/scruple-money/scruple';

export interface ExplorerTabProps {
  status: EngineStatusSnapshot;
  onStatusChange: (next: EngineStatusSnapshot) => void;
  onOpenSettings?: () => void;
}

export function getNodeStatusTone(node: NodeStatusSnapshot): StatusTone {
  switch (node.state) {
    case 'connected':
      return node.readOnly ? 'warning' : 'success';
    case 'connecting':
      return 'warning';
    case 'error':
      return node.errorCode === 'UNAUTHORIZED' ? 'warning' : 'danger';
    case 'disconnected':
      return node.errorCode === 'UNAUTHORIZED' ? 'warning' : 'danger';
    default:
      return 'neutral';
  }
}

export function resolveExplorerLookupUrl(rawInput: string, tipHash?: string | null): string {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return `${EXPLORER_BASE_URL}/`;
  }
  if (/^\d+$/.test(trimmed)) {
    return `${EXPLORER_BASE_URL}/block/${trimmed}`;
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    if (tipHash && lower === tipHash.toLowerCase()) {
      return `${EXPLORER_BASE_URL}/block/${lower}`;
    }
    return `${EXPLORER_BASE_URL}/tx/${lower}`;
  }
  if (/^(xsl1|txsl1|dxsl1)[0-9a-z]+$/i.test(trimmed)) {
    return `${EXPLORER_BASE_URL}/address/${encodeURIComponent(trimmed.toLowerCase())}`;
  }
  return `${EXPLORER_BASE_URL}/`;
}

function shortMiddle(value: string, lead = 8, tail = 6): string {
  if (value.length <= lead + tail + 3) return value;
  return `${value.slice(0, lead)}…${value.slice(-tail)}`;
}

function formatDustFloor(dustFloorGrains: string | null): { short: string; full?: string } {
  if (!dustFloorGrains) return { short: '—' };
  try {
    const trimmed = dustFloorGrains.trim();
    if (!/^\d+$/.test(trimmed)) return { short: '—' };
    const grains = BigInt(trimmed);
    const full = formatScruple(grains, { unit: 'grains', showSymbol: true });
    if (grains >= 100_000_000n) {
      return {
        short: formatScruple(grains, {
          unit: 'xsl',
          minDecimals: 0,
          maxDecimals: 4,
          showSymbol: true,
        }),
        full,
      };
    }
    const grouped = formatScruple(grains, { unit: 'grains', showSymbol: false });
    return { short: `${grouped} gr`, full };
  } catch {
    return { short: '—' };
  }
}

function getHeroHeadline(node: NodeStatusSnapshot): {
  text: string;
  href: string | null;
  muted: boolean;
} {
  if (node.state === 'connected' && node.blockHeight !== null) {
    return {
      text: `#${node.blockHeight.toLocaleString()}`,
      href: `${EXPLORER_BASE_URL}/block/${node.blockHeight}`,
      muted: false,
    };
  }
  if (node.state === 'connecting') {
    return { text: 'Syncing…', href: null, muted: true };
  }
  if (node.errorCode === 'UNAUTHORIZED') {
    return { text: 'Auth needed', href: null, muted: true };
  }
  if (node.state === 'connected') {
    return { text: 'Online', href: null, muted: false };
  }
  return { text: 'Offline', href: null, muted: true };
}

export function ExplorerTab({ status, onStatusChange, onOpenSettings }: ExplorerTabProps) {
  const { pushToast } = useToast();
  const [refreshing, setRefreshing] = useState(false);
  const [lookupInput, setLookupInput] = useState('');

  const { node, activeWallet } = status;
  const nodeTone = getNodeStatusTone(node);
  const cleanLabel = node.label.replace(/\s*\(read-only\)\s*$/i, '').trim() || 'Scruple Node';
  const connectionLabel = node.readOnly
    ? 'Scruple Explorer'
    : `${cleanLabel} · Full node`;

  const headline = getHeroHeadline(node);
  const dust = formatDustFloor(node.dustFloorGrains);
  const primaryAddress = activeWallet?.primaryAddress ?? null;
  const showErrorNotice = node.state === 'error' || node.state === 'disconnected';

  async function handleRefresh() {
    setRefreshing(true);
    try {
      const nextNode = await walletClient.pingNode();
      const nextStatus = await walletClient.getStatus();
      onStatusChange({ ...nextStatus, node: nextNode });
      if (nextNode.state === 'connected' && nextNode.blockHeight !== null) {
        pushToast(`Tip #${nextNode.blockHeight.toLocaleString()} · ${nextNode.network}`, 'success');
      } else if (nextNode.errorCode === 'UNAUTHORIZED') {
        pushToast('Configure your Scruple node .cookie in Settings', 'warning');
      } else if (nextNode.errorMessage) {
        pushToast(nextNode.errorMessage, 'warning');
      }
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Unable to refresh chain status', 'danger');
    } finally {
      setRefreshing(false);
    }
  }

  function handleLookupSubmit(event: FormEvent) {
    event.preventDefault();
    const targetUrl = resolveExplorerLookupUrl(lookupInput, node.tipHash);
    window.open(targetUrl, '_blank', 'noopener,noreferrer');
  }

  const noticeColor =
    node.errorCode === 'UNAUTHORIZED' ? 'var(--warning-text)' : 'var(--danger-text)';
  const noticeText =
    node.errorMessage ||
    (node.errorCode === 'UNAUTHORIZED'
      ? 'RPC cookie required to query this node'
      : node.errorCode === 'NETWORK_MISMATCH'
        ? 'Connected node is on a different network'
        : 'Unable to reach Scruple node');

  return (
    <div className="space-y-5">
      {/* Chain Hero */}
      <section className="mill-hero p-4 space-y-3.5">
        {/* Top bar: status dot + connection label + quiet refresh */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <StatusDot
              tone={nodeTone}
              pulse={node.state === 'connecting'}
              size="sm"
              label={connectionLabel}
            />
            <span
              className="truncate text-xs font-medium"
              style={{ color: 'var(--text-secondary)' }}
            >
              {connectionLabel}
            </span>
          </div>

          <IconButton
            quiet
            label="Refresh chain status"
            disabled={refreshing}
            onClick={() => void handleRefresh()}
            className="shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          </IconButton>
        </div>

        {/* Hero block height figure + network / tipHash */}
        <div className="space-y-1">
          {headline.href ? (
            <a
              href={headline.href}
              target="_blank"
              rel="noreferrer"
              title={`Open block ${headline.text} on explorer.scruple.money`}
              className="group inline-flex items-baseline gap-1.5 rounded-[var(--radius-control)] focus-visible:outline-offset-4"
            >
              <span className="mill-telemetry text-[30px] leading-[1.1] font-semibold tracking-tight group-hover:underline">
                {headline.text}
              </span>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0 opacity-45 transition-opacity group-hover:opacity-100"
                style={{ color: 'var(--text-subtle)' }}
              />
            </a>
          ) : (
            <div
              className="mill-telemetry text-[30px] leading-[1.1] font-semibold tracking-tight"
              style={headline.muted ? { color: 'var(--text-secondary)' } : undefined}
            >
              {headline.text}
            </div>
          )}

          <div
            className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono text-[11px]"
            style={{ color: 'var(--text-subtle)' }}
          >
            <span>{node.network}</span>
            {node.tipHash ? (
              <>
                <span aria-hidden="true" className="opacity-60">
                  ·
                </span>
                <InlineCopyText
                  value={node.tipHash}
                  display={shortMiddle(node.tipHash, 8, 6)}
                  label="Copy tip hash"
                  onCopied={() => pushToast('Tip hash copied', 'success')}
                />
              </>
            ) : null}
          </div>
        </div>

        {/* Compact 4-column telemetry row */}
        <div
          className="grid grid-cols-4 gap-2 pt-3 border-t"
          style={{ borderColor: 'var(--divider)' }}
        >
          <div className="min-w-0 space-y-0.5">
            <p className="text-[10px] font-medium truncate" style={{ color: 'var(--text-subtle)' }}>
              Mempool
            </p>
            <p className="mill-telemetry text-xs font-semibold truncate select-text cursor-text">
              {node.mempoolLen !== null ? node.mempoolLen.toLocaleString() : '—'}
            </p>
          </div>

          <div className="min-w-0 space-y-0.5">
            <p className="text-[10px] font-medium truncate" style={{ color: 'var(--text-subtle)' }}>
              Peers
            </p>
            <p className="mill-telemetry text-xs font-semibold truncate select-text cursor-text">
              {node.peerCount !== null ? node.peerCount.toLocaleString() : '—'}
            </p>
          </div>

          <div className="min-w-0 space-y-0.5">
            <p className="text-[10px] font-medium truncate" style={{ color: 'var(--text-subtle)' }}>
              Maturity
            </p>
            <p
              className="mill-telemetry text-xs font-semibold truncate select-text cursor-text"
              title={
                node.coinbaseMaturity !== null
                  ? `${node.coinbaseMaturity.toLocaleString()} blocks`
                  : undefined
              }
            >
              {node.coinbaseMaturity !== null
                ? `${node.coinbaseMaturity.toLocaleString()} blk`
                : '—'}
            </p>
          </div>

          <div className="min-w-0 space-y-0.5">
            <p className="text-[10px] font-medium truncate" style={{ color: 'var(--text-subtle)' }}>
              Dust
            </p>
            <p
              className="mill-telemetry text-xs font-semibold truncate select-text cursor-text"
              title={dust.full}
            >
              {dust.short}
            </p>
          </div>
        </div>
      </section>

      {/* Slim Error Notice */}
      {showErrorNotice ? (
        <button
          type="button"
          onClick={onOpenSettings}
          disabled={!onOpenSettings}
          className="mill-notice w-full px-3 py-2 flex items-center justify-between gap-2 text-left cursor-pointer disabled:cursor-default"
          style={{ borderLeftColor: noticeColor }}
        >
          <span className="flex min-w-0 items-center gap-2">
            {node.errorCode === 'UNAUTHORIZED' ? (
              <KeyRound className="h-3.5 w-3.5 shrink-0" style={{ color: noticeColor }} />
            ) : node.errorCode === 'NETWORK_MISMATCH' ? (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" style={{ color: noticeColor }} />
            ) : (
              <WifiOff className="h-3.5 w-3.5 shrink-0" style={{ color: noticeColor }} />
            )}
            <span className="truncate text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
              {noticeText}
            </span>
          </span>
          {onOpenSettings ? (
            <span
              className="inline-flex items-center gap-0.5 text-[11px] font-medium shrink-0"
              style={{ color: 'var(--accent-strong)' }}
            >
              <span>Settings</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </span>
          ) : null}
        </button>
      ) : null}

      {/* Lookup Section */}
      <section className="space-y-2.5">
        <h3 className="mill-section-title px-0.5">Lookup</h3>

        <form onSubmit={handleLookupSubmit} className="flex items-center gap-2">
          <Input
            value={lookupInput}
            onChange={(e) => setLookupInput(e.target.value)}
            placeholder="Block height, txid, or address"
            aria-label="Block height, txid, or address"
            spellCheck={false}
            autoComplete="off"
            className="!h-8 min-w-0 flex-1 font-mono text-xs"
          />
          <Button type="submit" variant="secondary" size="sm" className="shrink-0">
            Open
          </Button>
        </form>

        <div className="mill-list">
          <a
            href={`${EXPLORER_BASE_URL}/blocks`}
            target="_blank"
            rel="noreferrer"
            className="mill-row-interactive flex items-center justify-between gap-3 py-2.5 px-1"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Blocks
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Browse recent blocks
              </p>
            </div>
            <ExternalLink
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--text-subtle)' }}
            />
          </a>

          <a
            href={`${EXPLORER_BASE_URL}/mempool`}
            target="_blank"
            rel="noreferrer"
            className="mill-row-interactive flex items-center justify-between gap-3 py-2.5 px-1"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Mempool
              </p>
              <p className="text-[11px] font-mono" style={{ color: 'var(--text-subtle)' }}>
                {node.mempoolLen !== null
                  ? `${node.mempoolLen.toLocaleString()} pending`
                  : 'Pending transactions'}
              </p>
            </div>
            <ExternalLink
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--text-subtle)' }}
            />
          </a>

          <a
            href={`${EXPLORER_BASE_URL}/analytics`}
            target="_blank"
            rel="noreferrer"
            className="mill-row-interactive flex items-center justify-between gap-3 py-2.5 px-1"
          >
            <div className="min-w-0">
              <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                Analytics
              </p>
              <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                Network metrics
              </p>
            </div>
            <ExternalLink
              className="h-3.5 w-3.5 shrink-0"
              style={{ color: 'var(--text-subtle)' }}
            />
          </a>

          {primaryAddress ? (
            <a
              href={`${EXPLORER_BASE_URL}/address/${encodeURIComponent(primaryAddress)}`}
              target="_blank"
              rel="noreferrer"
              className="mill-row-interactive flex items-center justify-between gap-3 py-2.5 px-1"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Your primary address
                </p>
                <p
                  className="font-mono text-[11px] truncate"
                  style={{ color: 'var(--text-subtle)' }}
                >
                  {shortMiddle(primaryAddress, 12, 8)}
                </p>
              </div>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
            </a>
          ) : null}
        </div>
      </section>

      {/* Node Connection Section */}
      <section className="space-y-2.5">
        <h3 className="mill-section-title px-0.5">Node connection</h3>

        {node.readOnly ? (
          <>
            <p
              className="px-0.5 text-[11px] leading-relaxed text-pretty"
              style={{ color: 'var(--text-subtle)' }}
            >
              Explorer bootstrap is read-only for balances and history. Connect your own Scruple
              full node to send XSL and keep queries private.
            </p>

            <div className="mill-list">
              {onOpenSettings ? (
                <button
                  type="button"
                  onClick={onOpenSettings}
                  className="mill-row-interactive flex w-full items-center justify-between gap-3 py-2.5 px-1 text-left cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Server
                      className="h-3.5 w-3.5 shrink-0"
                      style={{ color: 'var(--accent-strong)' }}
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                        Connect local node
                      </p>
                      <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                        Configure RPC URL &amp; cookie in Settings
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--text-subtle)' }}
                  />
                </button>
              ) : null}

              <a
                href={FULL_NODE_DOWNLOAD_URL}
                target="_blank"
                rel="noreferrer"
                className="mill-row-interactive flex items-center justify-between gap-3 py-2.5 px-1"
              >
                <div className="min-w-0">
                  <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                    Download Scruple full node
                  </p>
                  <p className="font-mono text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                    github.com/scruple-money/scruple
                  </p>
                </div>
                <ExternalLink
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--text-subtle)' }}
                />
              </a>
            </div>
          </>
        ) : (
          <div className="mill-list">
            <div className="flex items-center justify-between gap-3 py-2.5 px-1">
              <span className="text-xs font-medium shrink-0" style={{ color: 'var(--text-strong)' }}>
                Endpoint
              </span>
              <span
                className="font-mono text-[11px] truncate text-right"
                style={{ color: 'var(--text-subtle)' }}
                title={node.url}
              >
                {node.url}
              </span>
            </div>

            {onOpenSettings ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="mill-row-interactive flex w-full items-center justify-between gap-3 py-2.5 px-1 text-left cursor-pointer"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <Server
                    className="h-3.5 w-3.5 shrink-0"
                    style={{ color: 'var(--accent-strong)' }}
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                      Manage node profiles
                    </p>
                    <p className="text-[11px] truncate" style={{ color: 'var(--text-subtle)' }}>
                      {cleanLabel} · {node.network}
                    </p>
                  </div>
                </div>
                <ChevronRight
                  className="h-3.5 w-3.5 shrink-0"
                  style={{ color: 'var(--text-subtle)' }}
                />
              </button>
            ) : null}

            <a
              href={`${EXPLORER_BASE_URL}/`}
              target="_blank"
              rel="noreferrer"
              className="mill-row-interactive flex items-center justify-between gap-3 py-2.5 px-1"
            >
              <div className="min-w-0">
                <p className="text-xs font-medium" style={{ color: 'var(--text-strong)' }}>
                  Open explorer.scruple.money
                </p>
                <p className="text-[11px]" style={{ color: 'var(--text-subtle)' }}>
                  Public web block explorer
                </p>
              </div>
              <ExternalLink
                className="h-3.5 w-3.5 shrink-0"
                style={{ color: 'var(--text-subtle)' }}
              />
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
