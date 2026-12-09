import type { DisplayUnit } from '../lib/amount';
import type {
  DerivedAddressRecord,
  NodeProfile,
  PoolProfile,
  PublicMetadata,
  ScrupleNetwork,
  ThemeMode,
  WalletSummary,
} from '../keystore/migrations';

export type {
  DerivedAddressRecord,
  DisplayUnit,
  NodeProfile,
  PoolProfile,
  PublicMetadata,
  ScrupleNetwork,
  ThemeMode,
  WalletSummary,
};

export const MILL_ENGINE_PORT = 'mill-engine' as const;
export const MILL_UI_PORT = 'mill-ui' as const;
export const AUTO_LOCK_ALARM_NAME = 'mill-auto-lock' as const;

export type VaultState = 'uninitialized' | 'locked' | 'unlocked';
export type MinerMode = 'pool' | 'solo';
export type MinerRunState = 'idle' | 'starting' | 'mining' | 'stopping';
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
  direction: 'received' | 'sent' | 'mined' | 'self';
  amountGrains: string;
  feeGrains: string;
  blockHeight: number | null;
  timestamp: number | null;
  confirmations: number;
  coinbase: boolean;
}

export interface WalletSyncSnapshot {
  walletId: string;
  syncing: boolean;
  syncedHeight: number | null;
  syncedAt: number | null;
  spendableGrains: string;
  immatureGrains: string;
  utxos: WalletUtxoRecord[];
  history: WalletHistoryRecord[];
  discoveredAddresses: number;
  error: string | null;
}

export interface MinerStatusSnapshot {
  state: MinerRunState;
  mode: MinerMode;
  threads: number;
  maxThreads: number;
  hashrateHps: number;
  acceptedShares: number;
  rejectedShares: number;
  sharedArrayBufferAvailable: boolean;
  userAgent: string;
  wasmReady: boolean;
}

export interface SettingsPatch {
  theme?: ThemeMode;
  unit?: DisplayUnit;
  hideBalances?: boolean;
  ambientScene?: boolean;
  autoLockMinutes?: number;
  network?: ScrupleNetwork;
  activeNodeId?: string;
  activePoolId?: string;
  nodeProfiles?: NodeProfile[];
  poolProfiles?: PoolProfile[];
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

export interface EngineStatusSnapshot {
  flavor: 'store' | 'full';
  vaultState: VaultState;
  activeWallet: WalletSummary | null;
  activeWalletSync: WalletSyncSnapshot | null;
  wallets: WalletSummary[];
  metadata: PublicMetadata;
  node: NodeStatusSnapshot;
  miner?: MinerStatusSnapshot;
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
  | { type: 'WALLET_LIST' }
  | { type: 'WALLET_SELECT'; payload: { walletId: string } }
  | {
      type: 'WALLET_ADD';
      payload: {
        walletName?: string;
        recoveryWords?: string[];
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
  | { type: 'WALLET_SYNC'; payload?: { walletId?: string; rescan?: boolean } }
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
  | { type: 'SETTINGS_UPDATE'; payload: SettingsPatch }
  | { type: 'MINER_STATUS' }
  | { type: 'MINER_CONFIGURE'; payload: { mode?: MinerMode; threads?: number } }
  | { type: 'NODE_PING'; payload?: { nodeId?: string } }
  | { type: 'VAULT_RESET' };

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
  WALLET_SYNC: EngineStatusSnapshot;
  ADDRESS_VALIDATE: AddressValidationResult;
  MNEMONIC_VALIDATE: {
    valid: boolean;
    wordCount: number;
    error?: string;
  };
  TX_BUILD_AND_SIGN: SignedTxResult;
  TX_SEND: SendTxResult;
  SETTINGS_UPDATE: EngineStatusSnapshot;
  MINER_STATUS: MinerStatusSnapshot;
  MINER_CONFIGURE: MinerStatusSnapshot;
  NODE_PING: NodeStatusSnapshot;
  VAULT_RESET: EngineStatusSnapshot;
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
    };

export interface PortEventEnvelope {
  kind: 'event';
  event: EngineEvent;
}

export type PortEnvelope = PortRequestEnvelope | PortResponseEnvelope | PortErrorEnvelope | PortEventEnvelope;
