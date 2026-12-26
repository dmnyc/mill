var __defProp = Object.defineProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// src/types/errors.ts
var ScrupleError = class extends Error {
  code;
  cause;
  constructor(code, message, cause) {
    super(message);
    this.name = "ScrupleError";
    this.code = code;
    this.cause = cause;
  }
};
var CryptoError = class extends ScrupleError {
  constructor(message, cause) {
    super("CRYPTO_ERROR", message, cause);
    this.name = "CryptoError";
  }
};
var InvalidAddressError = class extends ScrupleError {
  constructor(message, cause) {
    super("INVALID_ADDRESS", message, cause);
    this.name = "InvalidAddressError";
  }
};
var InsufficientFundsError = class extends ScrupleError {
  availableGrains;
  requiredGrains;
  constructor(availableGrains, requiredGrains, detail) {
    super(
      "INSUFFICIENT_FUNDS",
      detail ?? `Insufficient funds: available ${availableGrains} grains, required ${requiredGrains} grains`
    );
    this.name = "InsufficientFundsError";
    this.availableGrains = availableGrains;
    this.requiredGrains = requiredGrains;
  }
};
var NetworkError = class extends ScrupleError {
  status;
  constructor(message, options) {
    super("NETWORK_ERROR", message, options?.cause);
    this.name = "NetworkError";
    this.status = options?.status;
  }
};
var RpcError = class extends ScrupleError {
  method;
  rpcCode;
  constructor(method, message, rpcCode, cause) {
    super("RPC_ERROR", `RPC "${method}" failed: ${message}`, cause);
    this.name = "RpcError";
    this.method = method;
    this.rpcCode = rpcCode;
  }
};
var ElectrumError = class extends ScrupleError {
  method;
  rpcCode;
  constructor(method, message, rpcCode, cause) {
    super("ELECTRUM_ERROR", `Electrum "${method}" failed: ${message}`, cause);
    this.name = "ElectrumError";
    this.method = method;
    this.rpcCode = rpcCode;
  }
};
var MintErrorCode = {
  INVALID_REQUEST: 1e3,
  STARK_VERIFICATION_FAILED: 1001,
  PROOF_TOO_LARGE: 1002,
  BODY_TOO_LARGE: 1003,
  LOCK_VERIFICATION_FAILED: 1004,
  QUOTE_EXPIRED: 1005,
  INVALID_ANCHOR_ROOT: 1006,
  MINT_AUTH_FAILED: 1007,
  PAYMENT_REQUIRED: 2001,
  NOT_FOUND: 3001,
  CONFLICT: 4001,
  NULLIFIER_ALREADY_SPENT: 4002,
  NULLIFIER_PENDING: 4003,
  TREE_PRUNED: 4010,
  RATE_LIMITED: 4290,
  INTERNAL_ERROR: 5e3,
  SERVICE_UNAVAILABLE: 5001,
  FEDERATION_MIGRATING: 5002,
  INSUFFICIENT_HOT_LIQUIDITY: 5003,
  CIRCUIT_BREAKER_TRIPPED: 5004
};
var MintApiError = class extends ScrupleError {
  httpStatus;
  apiCode;
  detail;
  constructor(httpStatus, apiCode, detail) {
    super(`MINT_API_${apiCode}`, `Mint API error ${apiCode} (HTTP ${httpStatus}): ${detail}`);
    this.name = "MintApiError";
    this.httpStatus = httpStatus;
    this.apiCode = apiCode;
    this.detail = detail;
  }
};
var AttestationError = class extends ScrupleError {
  constructor(message, cause) {
    super("ATTESTATION_ERROR", message, cause);
    this.name = "AttestationError";
  }
};
var StorageError = class extends ScrupleError {
  constructor(message, cause) {
    super("STORAGE_ERROR", message, cause);
    this.name = "StorageError";
  }
};

export { AttestationError, CryptoError, ElectrumError, InsufficientFundsError, InvalidAddressError, MintApiError, MintErrorCode, NetworkError, RpcError, ScrupleError, StorageError, __export };
