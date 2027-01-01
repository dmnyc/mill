import type { DisplayUnit } from '../lib/amount';
import type {
  DerivedAddressRecord,
  NodeProfile,
  NodeProfileMode,
  NostrIdentitySummary,
  NostrProfileMetadata,
  NostrRelayMap,
  NostrRelayPolicy,
  PublicMetadata,
  ScrupleNetwork,
  ThemeMode,
  WalletSummary,
} from '../keystore/migrations';
import type { SignedNostrEvent, UnsignedNostrEvent } from '../nostr/crypto';
import type { FederationPreview } from '../ecash/federation-preview';
import type {
  EcashFederationView,
  EcashInboxEntry,
  EcashOutboxEntry,
  EcashPendingMeltView,
  EcashPendingMintView,
  EcashStatus,
} from '../ecash/service';
import type {
  AuthorizedAppEntry,
  IdentityPermissionsSnapshot,
  NostrSigningHistoryEntry,
  NostrSigningHistoryOutcome,
} from '../nostr/permissions';
import type {
  EventKindClassification,
  NostrProviderMethod,
  NostrSecurityAlert,
  NostrSecurityAlertCode,
  NostrSecurityAlertSeverity,
  NostrTrustLevel,
  PolicyDecision,
  PolicyDenyCode,
} from '../nostr/policy';

export type {
  AuthorizedAppEntry,
  EcashFederationView,
  EcashInboxEntry,
  EcashOutboxEntry,
  EcashPendingMeltView,
  EcashPendingMintView,
  EcashStatus,
  FederationPreview,
  DerivedAddressRecord,
  DisplayUnit,
  EventKindClassification,
  IdentityPermissionsSnapshot,
  NodeProfile,
  NodeProfileMode,
  NostrIdentitySummary,
  NostrProfileMetadata,
  NostrProviderMethod,
  NostrRelayMap,
  NostrRelayPolicy,
  NostrSecurityAlert,
  NostrSecurityAlertCode,
  NostrSecurityAlertSeverity,
  NostrSigningHistoryEntry,
  NostrSigningHistoryOutcome,
  NostrTrustLevel,
  PolicyDecision,
  PolicyDenyCode,
  PublicMetadata,
  ScrupleNetwork,
  SignedNostrEvent,
  ThemeMode,
  UnsignedNostrEvent,
  WalletSummary,
};

export const MILL_ENGINE_PORT = 'mill-engine' as const;
export const MILL_UI_PORT = 'mill-ui' as const;
export const MILL_PROMPT_PORT = 'mill-prompt' as const;
export const AUTO_LOCK_ALARM_NAME = 'mill-auto-lock' as const;
export const NOSTR_RELAX_ALARM_NAME = 'mill-nostr-relax' as const;
/** Polls open eCash mint quotes, melts, and queued receives while the vault is unlocked. */
export const ECASH_WATCH_ALARM_NAME = 'mill-ecash-watch' as const;
/** Longest wallet label accepted at creation and rename. */
export const WALLET_NAME_MAX_LENGTH = 40;

export type VaultState = 'uninitialized' | 'locked' | 'unlocked';
export type NodeConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export type NodeErrorCode =
  | 'UNAUTHORIZED'
  | 'OFFLINE'
  | 'TIMEOUT'
  | 'HTTP_ERROR'
  | 'RPC_ERROR'
  | 'NETWORK_MISMATCH';

export interface NodeStatusSnapshot {
  state: NodeConnectionState;
  profileId: string;
  label: string;
  url: string;
  network: ScrupleNetwork;
  /** Transport mode of the active profile (`electrum` JSON-RPC 2.0 or local/custom full node `rpc`). */
  mode: NodeProfileMode;
  blockHeight: number | null;
  peerCount: number | null;
  mempoolLen: number | null;
  coinbaseMaturity: number | null;
  dustFloorGrains: string | null;
  tipHash: string | null;
  lastCheckedAt: number | null;
  errorCode: NodeErrorCode | null;
  errorMessage: string | null;
}

export interface WalletUtxoRecord {
  outpointKey: string;
  height: number;
  txIndex: number;
  outIndex: number;
  txidHex: string;
  addrHashHex: string;
  address: string;
  hdIndex: number;
  addressKind: 'receive' | 'change';
  amountGrains: string;
  isCoinbase: boolean;
  mature: boolean;
  confirmations: number;
}

export interface WalletHistoryRecord {
  txid: string;
  direction: 'received' | 'sent' | 'self';
  amountGrains: string;
  feeGrains: string;
  blockHeight: number | null;
  timestamp: number | null;
  confirmations: number;
  coinbase: boolean;
}

/** Full transaction history for one wallet, fetched on demand for CSV export. */
export interface WalletHistoryExport {
  walletId: string;
  walletName: string;
  network: ScrupleNetwork;
  exportedAt: number;
  entries: WalletHistoryRecord[];
  /** True when history exceeded the export cap and older entries were left out. */
  truncated: boolean;
}

export interface WalletSyncSnapshot {
  walletId: string;
  syncing: boolean;
  syncedHeight: number | null;
  syncedAt: number | null;
  spendableGrains: string;
  immatureGrains: string;
  /** Change from sent transactions still in the mempool; not spendable until confirmed. */
  pendingChangeGrains: string;
  utxos: WalletUtxoRecord[];
  history: WalletHistoryRecord[];
  discoveredAddresses: number;
  error: string | null;
}

export interface SettingsPatch {
  theme?: ThemeMode;
  unit?: DisplayUnit;
  hideBalances?: boolean;
  ambientScene?: boolean;
  autoLockMinutes?: number;
  network?: ScrupleNetwork;
  activeNodeId?: string;
  nodeProfiles?: NodeProfile[];
}

export interface AddressValidationResult {
  valid: boolean;
  canonical?: string;
  network?: ScrupleNetwork;
  version?: number;
  kind?: 'single_sig' | 'multisig';
  addressHashHex?: string;
  error?: string;
}

export interface TxInputSpec {
  height: number;
  txIndex: number;
  outIndex: number;
  txidHex: string;
  amountGrains: string;
  addrHashHex?: string;
  hdIndex: number;
  isCoinbase?: boolean;
}

export interface TxOutputSpec {
  address: string;
  amountGrains: string;
}

export interface BuildAndSignTxPayload {
  walletId?: string;
  inputs: TxInputSpec[];
  outputs: TxOutputSpec[];
  feeRateGrainsPerByte?: number;
  explicitFeeGrains?: string;
  changeAddressIndex?: number;
}

export interface SignedTxResult {
  rawTxHex: string;
  txid: string;
  wtxid: string;
  sighash: string;
  sizeBytes: number;
  feeGrains: string;
  changeGrains: string;
  inputsCount: number;
  outputsCount: number;
  changeAddress: string | null;
  changeAddressIndex: number | null;
}

export interface SendTxPayload {
  walletId?: string;
  toAddress: string;
  amountGrains: string;
  feeRateGrainsPerByte?: number;
  fastFluff?: boolean;
  selectedOutpoints?: string[];
}

export interface SendTxResult {
  txid: string;
  wtxid: string;
  feeGrains: string;
  changeGrains: string;
  sizeBytes: number;
  inputsCount: number;
  outputsCount: number;
  fastFluff: boolean;
  status: EngineStatusSnapshot;
}

export interface VaultRestoreArchiveResult {
  status: EngineStatusSnapshot;
  importedScruple: number;
  skippedScruple: number;
  importedNostr: number;
  skippedNostr: number;
}

export interface NostrApprovalGrant {
  trustLevel?: NostrTrustLevel;
  standingKind?: number;
  relaxMinutes?: number;
}

export type NostrIdentityResolutionSource =
  | 'explicit_author'
  | 'user_selected'
  | 'site_binding'
  | 'active_default';

export interface NostrProviderEvaluateResult {
  decision: PolicyDecision;
  host: string;
  identity: NostrIdentitySummary | null;
  identitySource: NostrIdentityResolutionSource;
  /** True when `event.pubkey` explicitly constrains which identity may sign. */
  identityLocked: boolean;
  /** True when >1 distinct identity has permissions on this host. */
  isMultiAccountHost: boolean;
  activeIdentityPubkey: string | null;
  availableIdentities: NostrIdentitySummary[];
  /** Trust levels per pubkey for this host so the identity picker can indicate blocked/trusted state. */
  hostTrustByPubkey: Record<string, NostrTrustLevel>;
  summary: string | null;
  vaultState: VaultState;
}

export interface EngineStatusSnapshot {
  vaultState: VaultState;
  activeWallet: WalletSummary | null;
  activeWalletSync: WalletSyncSnapshot | null;
  wallets: WalletSummary[];
  activeNostrIdentity: NostrIdentitySummary | null;
  nostrIdentities: NostrIdentitySummary[];
  metadata: PublicMetadata;
  node: NodeStatusSnapshot;
  version: string;
  target: 'chrome' | 'firefox';
  unlockedAt: number | null;
  lastActivityAt: number | null;
}

export type EngineRequest =
  | { type: 'WALLET_STATUS' }
  | {
      type: 'VAULT_CREATE';
      payload: {
        password: string;
        walletName?: string;
        recoveryWords?: string[];
        /** The supplied words are a brand-new phrase (e.g. from dice), not a restore. */
        needsBackup?: boolean;
      };
    }
  | {
      type: 'VAULT_UNLOCK';
      payload: {
        password: string;
      };
    }
  | { type: 'VAULT_LOCK' }
  | { type: 'VAULT_AUTO_LOCK_CHECK'; payload?: { now?: number } }
  | {
      type: 'VAULT_CHANGE_PASSWORD';
      payload: {
        currentPassword: string;
        newPassword: string;
      };
    }
  | {
      type: 'VAULT_EXPORT_ARCHIVE';
      payload: {
        exportPassword: string;
        includeScruple: boolean;
        includeNostr: boolean;
      };
    }
  | {
      type: 'VAULT_RESTORE_ARCHIVE';
      payload: {
        archiveJson: string;
        exportPassword: string;
      };
    }
  | {
      type: 'SCRUPLE_PAPER_BACKUP_PDF';
      payload: {
        walletId?: string;
        password: string;
      };
    }
  | { type: 'WALLET_LIST' }
  | { type: 'WALLET_SELECT'; payload: { walletId: string } }
  | {
      type: 'WALLET_ADD';
      payload: {
        walletName?: string;
        recoveryWords?: string[];
        /** The supplied words are a brand-new phrase (e.g. from dice), not a restore. */
        needsBackup?: boolean;
      };
    }
  | {
      type: 'WALLET_NEXT_ADDRESS';
      payload?: {
        walletId?: string;
        kind?: 'receive' | 'change';
      };
    }
  | { type: 'WALLET_EXPORT_WORDS'; payload?: { walletId?: string } }
  | { type: 'WALLET_MARK_BACKED_UP'; payload?: { walletId?: string } }
  | { type: 'WALLET_RENAME'; payload: { walletId: string; name: string } }
  /** `confirm` must be the literal 'DELETE', typed by the user in Settings. */
  | { type: 'WALLET_REMOVE'; payload: { walletId: string; confirm: 'DELETE' } }
  | { type: 'WALLET_EXPORT_HISTORY'; payload?: { walletId?: string } }
  | {
      type: 'WALLET_SYNC';
      payload?: {
        walletId?: string;
        rescan?: boolean;
        /**
         * Automatic poll from the open panel: doesn't count as user activity for auto-lock
         * and doesn't flag the wallet as syncing (no spinner).
         */
        background?: boolean;
      };
    }
  | {
      type: 'ADDRESS_VALIDATE';
      payload: {
        address: string;
        expectedNetwork?: ScrupleNetwork;
      };
    }
  | {
      type: 'MNEMONIC_VALIDATE';
      payload: {
        words: string[];
      };
    }
  | {
      type: 'TX_BUILD_AND_SIGN';
      payload: BuildAndSignTxPayload;
    }
  | {
      type: 'TX_SEND';
      payload: SendTxPayload;
    }
  | { type: 'NOSTR_CREATE'; payload?: { name?: string } }
  | {
      type: 'NOSTR_PREVIEW_KEY';
      payload: {
        secret: string;
        nip49Password?: string;
      };
    }
  | {
      type: 'NOSTR_IMPORT';
      payload: {
        name?: string;
        secret: string;
        nip49Password?: string;
        skipProfileFetch?: boolean;
        prefetchedProfile?: NostrProfileMetadata;
        prefetchedRelays?: NostrRelayMap;
      };
    }
  | { type: 'NOSTR_SELECT'; payload: { identityId: string } }
  | { type: 'NOSTR_RENAME'; payload: { identityId: string; name: string } }
  | { type: 'NOSTR_REORDER'; payload: { orderedIds: string[] } }
  | { type: 'NOSTR_UPDATE_RELAYS'; payload: { identityId: string; relays: NostrRelayMap } }
  | {
      type: 'NOSTR_FETCH_PROFILE';
      payload?: {
        identityId?: string;
        applyRelays?: boolean;
        autoName?: boolean;
      };
    }
  | {
      type: 'NOSTR_LOOKUP_PROFILES';
      payload: {
        pubkeys: string[];
        relayHints?: string[];
      };
    }
  | {
      type: 'NOSTR_UPDATE_PROFILE';
      payload: {
        identityId?: string;
        profile: NostrProfileMetadata;
        publish?: boolean;
        syncLabel?: boolean;
      };
    }
  | {
      type: 'NOSTR_PUBLISH_RELAYS';
      payload?: {
        identityId?: string;
        relays?: NostrRelayMap;
      };
    }
  | {
      type: 'NOSTR_BLOSSOM_UPLOAD';
      payload: {
        identityId?: string;
        purpose: 'avatar' | 'banner';
        fileBase64: string;
        mimeType: string;
        approved: boolean;
      };
    }
  | { type: 'NOSTR_DELETE'; payload: { identityId: string } }
  | { type: 'NOSTR_EXPORT_NSEC'; payload: { identityId?: string; password: string } }
  | { type: 'NOSTR_EXPORT_NIP49'; payload: { identityId?: string; nip49Password: string } }
  | {
      type: 'NOSTR_PAPER_BACKUP_PDF';
      payload: {
        identityId?: string;
        mode: 'nsec' | 'ncryptsec';
        vaultPassword?: string;
        nip49Password?: string;
      };
    }
  | { type: 'NOSTR_PERMISSIONS_GET'; payload?: { pubkey?: string } }
  | { type: 'NOSTR_PERMISSIONS_GET_ALL' }
  | { type: 'NOSTR_SITE_IDENTITY_SET'; payload: { host: string; pubkey: string } }
  | {
      type: 'NOSTR_PERMISSION_SET_TRUST';
      payload: { pubkey: string; host: string; level: NostrTrustLevel };
    }
  | {
      type: 'NOSTR_PERMISSION_REVOKE_KIND';
      payload: { pubkey: string; host: string; kind: number };
    }
  | { type: 'NOSTR_PERMISSION_REMOVE_HOST'; payload: { pubkey: string; host: string } }
  | {
      type: 'NOSTR_RELAX_START';
      payload: { pubkey: string; host: string; durationMinutes: number };
    }
  | { type: 'NOSTR_RELAX_CLEAR'; payload: { pubkey: string; host: string } }
  | { type: 'NOSTR_RELAX_PRUNE'; payload?: { now?: number } }
  | {
      type: 'NOSTR_HISTORY_GET';
      payload?: { pubkey?: string; host?: string; limit?: number };
    }
  | {
      type: 'NOSTR_HISTORY_CLEAR';
      payload?: { pubkey?: string; host?: string };
    }
  | {
      type: 'NOSTR_HISTORY_RECORD';
      payload: {
        host: string;
        pubkey: string | null;
        method: NostrProviderMethod;
        outcome: NostrSigningHistoryOutcome;
        eventKind?: number;
        eventId?: string;
        peerPubkey?: string;
        summary?: string;
        reason?: string;
        timestamp?: number;
      };
    }
  | {
      type: 'NOSTR_PROVIDER_EVALUATE';
      payload: {
        origin: string;
        method: NostrProviderMethod;
        pubkey?: string;
        event?: UnsignedNostrEvent;
        peerPubkey?: string;
        text?: string;
      };
    }
  | {
      type: 'NOSTR_PROVIDER_EXECUTE';
      payload: {
        origin: string;
        method: NostrProviderMethod;
        pubkey?: string;
        event?: UnsignedNostrEvent;
        peerPubkey?: string;
        text?: string;
        grant?: NostrApprovalGrant;
        rememberSiteIdentity?: boolean;
        auditOutcome?: 'approved' | 'auto_allowed';
        auditReason?: string;
      };
    }
  | { type: 'SETTINGS_UPDATE'; payload: SettingsPatch }
  | { type: 'NODE_PING'; payload?: { nodeId?: string } }
  | { type: 'VAULT_RESET' }
  // ---- eCash (SIP-0002). walletId defaults to the active wallet. Amounts are decimal grain strings.
  | { type: 'ECASH_STATUS'; payload?: { walletId?: string } }
  | { type: 'ECASH_PREVIEW_FEDERATION'; payload: { url: string; expectedFederationId?: string } }
  | {
      /** Check every joined federation: find new notes, drop spent ones, advance counters. */
      type: 'ECASH_REFRESH';
      payload?: {
        walletId?: string;
        /** Automatic refreshes don't count as activity for auto-lock. */
        background?: boolean;
      };
    }
  | { type: 'ECASH_TIP_KEY'; payload?: { walletId?: string } }
  | {
      type: 'ECASH_JOIN_FEDERATION';
      payload: { url: string; expectedFederationId?: string; walletId?: string };
    }
  | { type: 'ECASH_SYNC_FEDERATION'; payload: { federationId: string; walletId?: string } }
  | {
      type: 'ECASH_MINT_QUOTE';
      payload: { federationId: string; amountGrains: string; walletId?: string };
    }
  | { type: 'ECASH_MINT_CLAIM'; payload: { federationId: string; quoteId: string; walletId?: string } }
  | {
      type: 'ECASH_SEND';
      payload: { federationId: string; amountGrains: string; memo?: string; walletId?: string };
    }
  | { type: 'ECASH_OUTBOX_DISMISS'; payload: { id: string; walletId?: string } }
  /** Ask the guardians which sent tokens have been claimed. Doesn't count as activity for auto-lock. */
  | { type: 'ECASH_CHECK_SENT'; payload?: { walletId?: string } }
  /** `token` may be any text with a token in it, or an emoji hiding one. */
  | { type: 'ECASH_INSPECT_TOKEN'; payload: { token: string; walletId?: string } }
  | { type: 'ECASH_TOKEN_CLAIMED'; payload: { token: string; walletId?: string } }
  | { type: 'ECASH_RECEIVE'; payload: { token: string; walletId?: string } }
  | {
      type: 'ECASH_MELT_QUOTE';
      payload: {
        federationId: string;
        address: string;
        amountGrains: string;
        speed?: 'batched' | 'immediate';
        walletId?: string;
      };
    }
  | {
      type: 'ECASH_MELT';
      payload: { quoteId: string; refundMode?: 'pathA' | 'pathB'; walletId?: string };
    }
  | { type: 'ECASH_RESTORE'; payload: { federationId: string; walletId?: string } }
  | { type: 'ECASH_MIGRATE_TREE'; payload: { federationId: string; walletId?: string } }
  | { type: 'ECASH_WATCH_TICK' };

export interface EcashTokenInspection {
  /** The token found in the text. */
  token: string;
  federationId: string;
  gatewayUrl: string;
  totalGrains: string;
  memo: string;
  noteCount: number;
  joined: boolean;
  locked: boolean;
}

export interface EcashMeltQuoteView {
  quoteId: string;
  federationId: string;
  address: string;
  amountGrains: string;
  feeReserveGrains: string;
  speed: string;
  state: string;
  expiryUnix: number;
}

export interface EngineResponseMap {
  WALLET_STATUS: EngineStatusSnapshot;
  VAULT_CREATE: {
    status: EngineStatusSnapshot;
    recoveryWords: string[];
  };
  VAULT_UNLOCK: EngineStatusSnapshot;
  VAULT_LOCK: EngineStatusSnapshot;
  VAULT_AUTO_LOCK_CHECK: {
    locked: boolean;
    status: EngineStatusSnapshot;
  };
  VAULT_CHANGE_PASSWORD: EngineStatusSnapshot;
  VAULT_EXPORT_ARCHIVE: {
    filename: string;
    json: string;
    counts: {
      scrupleWallets: number;
      nostrIdentities: number;
    };
  };
  VAULT_RESTORE_ARCHIVE: VaultRestoreArchiveResult;
  SCRUPLE_PAPER_BACKUP_PDF: {
    filename: string;
    pdfBase64: string;
  };
  WALLET_LIST: {
    wallets: WalletSummary[];
    activeWalletId: string | null;
  };
  WALLET_SELECT: EngineStatusSnapshot;
  WALLET_ADD: {
    status: EngineStatusSnapshot;
    wallet: WalletSummary;
    recoveryWords: string[];
  };
  WALLET_NEXT_ADDRESS: {
    status: EngineStatusSnapshot;
    address: DerivedAddressRecord;
  };
  WALLET_EXPORT_WORDS: {
    walletId: string;
    words: string[];
  };
  WALLET_MARK_BACKED_UP: EngineStatusSnapshot;
  WALLET_RENAME: EngineStatusSnapshot;
  WALLET_REMOVE: EngineStatusSnapshot;
  WALLET_EXPORT_HISTORY: WalletHistoryExport;
  WALLET_SYNC: EngineStatusSnapshot;
  ADDRESS_VALIDATE: AddressValidationResult;
  MNEMONIC_VALIDATE: {
    valid: boolean;
    wordCount: number;
    error?: string;
  };
  TX_BUILD_AND_SIGN: SignedTxResult;
  TX_SEND: SendTxResult;
  NOSTR_CREATE: {
    status: EngineStatusSnapshot;
    identity: NostrIdentitySummary;
  };
  NOSTR_PREVIEW_KEY: {
    pubkey: string;
    npub: string;
    alreadyImported: boolean;
    profile: NostrProfileMetadata | null;
    relays: NostrRelayMap | null;
    respondedRelays: string[];
  };
  NOSTR_IMPORT: {
    status: EngineStatusSnapshot;
    identity: NostrIdentitySummary;
    profileFound?: boolean;
    relaysFound?: boolean;
  };
  NOSTR_SELECT: EngineStatusSnapshot;
  NOSTR_RENAME: EngineStatusSnapshot;
  NOSTR_REORDER: EngineStatusSnapshot;
  NOSTR_UPDATE_RELAYS: EngineStatusSnapshot;
  NOSTR_FETCH_PROFILE: {
    status: EngineStatusSnapshot;
    foundProfile: boolean;
    foundRelays: boolean;
    respondedRelays: string[];
  };
  NOSTR_LOOKUP_PROFILES: {
    profiles: Record<string, NostrProfileMetadata>;
  };
  NOSTR_UPDATE_PROFILE: {
    status: EngineStatusSnapshot;
    eventId: string | null;
    okRelays: string[];
    failedRelays: Array<{ url: string; reason: string }>;
  };
  NOSTR_PUBLISH_RELAYS: {
    status: EngineStatusSnapshot;
    eventId: string;
    okRelays: string[];
    failedRelays: Array<{ url: string; reason: string }>;
  };
  NOSTR_BLOSSOM_UPLOAD: {
    url: string;
    sha256: string;
    size: number;
    type: string;
    server: string;
  };
  NOSTR_DELETE: EngineStatusSnapshot;
  NOSTR_EXPORT_NSEC: {
    identityId: string;
    npub: string;
    nsec: string;
  };
  NOSTR_EXPORT_NIP49: {
    identityId: string;
    npub: string;
    ncryptsec: string;
  };
  NOSTR_PAPER_BACKUP_PDF: {
    filename: string;
    pdfBase64: string;
  };
  NOSTR_PERMISSIONS_GET: IdentityPermissionsSnapshot;
  NOSTR_PERMISSIONS_GET_ALL: { apps: AuthorizedAppEntry[] };
  NOSTR_SITE_IDENTITY_SET: { apps: AuthorizedAppEntry[] };
  NOSTR_PERMISSION_SET_TRUST: IdentityPermissionsSnapshot;
  NOSTR_PERMISSION_REVOKE_KIND: IdentityPermissionsSnapshot;
  NOSTR_PERMISSION_REMOVE_HOST: IdentityPermissionsSnapshot;
  NOSTR_RELAX_START: IdentityPermissionsSnapshot;
  NOSTR_RELAX_CLEAR: IdentityPermissionsSnapshot;
  NOSTR_RELAX_PRUNE: { activeCount: number };
  NOSTR_HISTORY_GET: { entries: NostrSigningHistoryEntry[] };
  NOSTR_HISTORY_CLEAR: { entries: NostrSigningHistoryEntry[] };
  NOSTR_HISTORY_RECORD: NostrSigningHistoryEntry;
  NOSTR_PROVIDER_EVALUATE: NostrProviderEvaluateResult;
  NOSTR_PROVIDER_EXECUTE: {
    result: unknown;
    blockedByGuard?: boolean;
    securityAlerts?: NostrSecurityAlert[];
  };
  SETTINGS_UPDATE: EngineStatusSnapshot;
  NODE_PING: NodeStatusSnapshot;
  VAULT_RESET: EngineStatusSnapshot;
  ECASH_STATUS: EcashStatus;
  ECASH_PREVIEW_FEDERATION: FederationPreview;
  ECASH_REFRESH: EcashStatus;
  ECASH_TIP_KEY: { pubkeyHex: string };
  ECASH_JOIN_FEDERATION: { preview: FederationPreview; status: EcashStatus };
  ECASH_SYNC_FEDERATION: EcashStatus;
  ECASH_MINT_QUOTE: { quote: EcashPendingMintView; status: EcashStatus };
  ECASH_MINT_CLAIM: EcashStatus;
  ECASH_SEND: { entry: EcashOutboxEntry; status: EcashStatus };
  ECASH_OUTBOX_DISMISS: EcashStatus;
  ECASH_CHECK_SENT: { claimed: number };
  ECASH_INSPECT_TOKEN: EcashTokenInspection;
  /** Null when its federation isn't joined or can't say. */
  ECASH_TOKEN_CLAIMED: { claimed: boolean | null };
  ECASH_RECEIVE: {
    receivedGrains: string | null;
    feeGrains: string | null;
    /** True when the federation was unreachable and the token was kept for a retry. */
    queued: boolean;
    status: EcashStatus;
  };
  ECASH_MELT_QUOTE: EcashMeltQuoteView;
  ECASH_MELT: EcashStatus;
  ECASH_RESTORE: { recoveredGrains: string; status: EcashStatus };
  ECASH_MIGRATE_TREE: EcashStatus;
  ECASH_WATCH_TICK: { pending: boolean };
}

export type EngineRequestType = EngineRequest['type'];

export interface PortRequestEnvelope {
  kind: 'request';
  id: string;
  request: EngineRequest;
}

export interface PortResponseEnvelope<T = unknown> {
  kind: 'response';
  id: string;
  ok: true;
  data: T;
}

export interface PortErrorEnvelope {
  kind: 'response';
  id: string;
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export type EngineEvent =
  | {
      type: 'STATE_CHANGED';
      snapshot: EngineStatusSnapshot;
    }
  | {
      type: 'AUTO_LOCKED';
      reason: 'inactivity' | 'manual';
      at: number;
    }
  | {
      type: 'NOSTR_PERMISSIONS_CHANGED';
      pubkey?: string;
      host?: string;
    }
  | {
      type: 'NOSTR_HISTORY_CHANGED';
      pubkey?: string;
      host?: string;
    }
  | {
      /** eCash state for a wallet changed (balance, quotes, outbox, inbox). */
      type: 'ECASH_CHANGED';
      walletId: string;
    };

export interface PortEventEnvelope {
  kind: 'event';
  event: EngineEvent;
}

export type PortEnvelope = PortRequestEnvelope | PortResponseEnvelope | PortErrorEnvelope | PortEventEnvelope;
