import type {
  NostrApprovalGrant,
  NostrIdentitySummary,
  NostrProviderMethod,
  PolicyDecision,
  ThemeMode,
  UnsignedNostrEvent,
  VaultState,
} from '../engine/protocol';

export interface PendingNostrPromptView {
  promptId: string;
  origin: string;
  host: string;
  method: NostrProviderMethod;
  vaultState: VaultState;
  theme: ThemeMode;
  identity: NostrIdentitySummary | null;
  decision: PolicyDecision;
  summary: string | null;
  event?: UnsignedNostrEvent;
  peerPubkey?: string;
  textPreview?: string;
}

export type PromptBgRequest =
  | { channel: 'mill-prompt-bg'; action: 'PROMPT_GET'; promptId: string }
  | { channel: 'mill-prompt-bg'; action: 'PROMPT_UNLOCK'; promptId: string; password: string }
  | {
      channel: 'mill-prompt-bg';
      action: 'PROMPT_DECIDE';
      promptId: string;
      decision: 'approve' | 'deny' | 'block';
      grant?: NostrApprovalGrant;
    };

export interface PromptBgResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}
