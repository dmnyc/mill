import type {
  NostrApprovalGrant,
  NostrIdentityResolutionSource,
  NostrIdentitySummary,
  NostrProviderMethod,
  NostrTrustLevel,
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
  identitySource: NostrIdentityResolutionSource;
  identityLocked: boolean;
  isMultiAccountHost: boolean;
  activeIdentityPubkey: string | null;
  availableIdentities: NostrIdentitySummary[];
  hostTrustByPubkey: Record<string, NostrTrustLevel>;
  decision: PolicyDecision;
  summary: string | null;
  event?: UnsignedNostrEvent;
  peerPubkey?: string;
  textPreview?: string;
  createdAt: number;
}

export type PromptBgRequest =
  | { channel: 'mill-prompt-bg'; action: 'PROMPT_LIST' }
  | { channel: 'mill-prompt-bg'; action: 'PROMPT_GET'; promptId: string }
  | { channel: 'mill-prompt-bg'; action: 'PROMPT_UNLOCK'; promptId?: string; password: string }
  | {
      channel: 'mill-prompt-bg';
      action: 'PROMPT_SET_IDENTITY';
      promptId: string;
      pubkey: string;
    }
  | {
      channel: 'mill-prompt-bg';
      action: 'PROMPT_DECIDE';
      promptId: string;
      decision: 'approve' | 'deny' | 'block';
      grant?: NostrApprovalGrant;
    }
  | {
      channel: 'mill-prompt-bg';
      action: 'PROMPT_DECIDE_BULK';
      scope: 'all' | 'host';
      host?: string;
      decision: 'deny' | 'block';
      pubkey?: string;
    };

export interface PromptBgResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface PortUiHelloEnvelope {
  kind: 'ui-hello';
  windowId: number | null;
  visible: boolean;
}

export interface PortPromptsEnvelope {
  kind: 'prompts';
  prompts: PendingNostrPromptView[];
}

export interface PortPromptActionEnvelope {
  kind: 'prompt-action';
  id: string;
  request: PromptBgRequest;
}

export interface PortPromptActionResponseEnvelope<T = unknown> {
  kind: 'prompt-action-response';
  id: string;
  ok: boolean;
  data?: T;
  error?: string;
}
