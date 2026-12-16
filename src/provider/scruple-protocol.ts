import type { ScrupleNetwork, ThemeMode, VaultState, WalletSummary } from '../engine/protocol';
import type { ScrupleTrustLevel } from '../scruple/permissions';

export type ScrupleProviderMethod =
  | 'scruple_connect'
  | 'scruple_getAddress'
  | 'scruple_getPublicKey'
  | 'scruple_getNetwork'
  | 'scruple_getNodeInfo'
  | 'scruple_signMessage'
  | 'scruple_sendTransaction';

export type ScrupleWalletResolutionSource = 'user_selected' | 'site_binding' | 'active_default';

export interface ScruplePromptTxPreview {
  toAddress: string;
  addressKind: 'single-sig' | 'multisig';
  amountGrains: string;
  amountXslFormatted: string;
  amountGrainsFormatted: string;
  feeRateGrainsPerByte: number;
  estimatedFeeGrains?: string;
  estimatedBytes?: number;
  estimatedFeeXslFormatted?: string;
  estimatedTotalGrains?: string;
  estimatedTotalXslFormatted?: string;
  spendableGrains?: string;
  spendableXslFormatted?: string;
  sufficientFunds?: boolean;
  estimateError?: string;
  fastFluff: boolean;
  label?: string;
  message?: string;
}

export interface PendingScruplePromptView {
  promptId: string;
  origin: string;
  host: string;
  insecureOrigin: boolean;
  method: ScrupleProviderMethod;
  vaultState: VaultState;
  theme: ThemeMode;
  hideBalances: boolean;
  network: ScrupleNetwork;
  wallet: WalletSummary | null;
  walletSource: ScrupleWalletResolutionSource;
  activeWalletId: string | null;
  availableWallets: WalletSummary[];
  hostTrustByWalletId: Record<string, ScrupleTrustLevel>;
  blocked: boolean;
  messagePreview?: string;
  messageFull?: string;
  messageTruncated?: boolean;
  messageHasUnsafeChars?: boolean;
  tx?: ScruplePromptTxPreview;
  createdAt: number;
}

export type ScruplePromptBgRequest =
  | { channel: 'mill-scruple-prompt-bg'; action: 'SCRUPLE_PROMPT_LIST' }
  | { channel: 'mill-scruple-prompt-bg'; action: 'SCRUPLE_PROMPT_UNLOCK'; password: string }
  | {
      channel: 'mill-scruple-prompt-bg';
      action: 'SCRUPLE_PROMPT_SET_WALLET';
      promptId: string;
      walletId: string;
    }
  | {
      channel: 'mill-scruple-prompt-bg';
      action: 'SCRUPLE_PROMPT_DECIDE';
      promptId: string;
      decision: 'approve' | 'deny' | 'block';
      feeRateGrainsPerByte?: number;
    }
  | {
      channel: 'mill-scruple-prompt-bg';
      action: 'SCRUPLE_PROMPT_DECIDE_BULK';
      scope: 'all' | 'host';
      host?: string;
      decision: 'deny' | 'block';
      walletId?: string;
    };

export interface ScruplePromptBgResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PortScruplePromptsEnvelope {
  kind: 'scruple-prompts';
  prompts: PendingScruplePromptView[];
}

export interface PortScruplePromptActionEnvelope {
  kind: 'scruple-prompt-action';
  id: string;
  request: ScruplePromptBgRequest;
}

export interface PortScruplePromptActionResponseEnvelope<T = unknown> {
  kind: 'scruple-prompt-action-response';
  id: string;
  ok: boolean;
  data?: T;
  error?: string;
}
