import { BaseError, ContractFunctionRevertedError, UserRejectedRequestError } from "viem";

/** Error body shape of api-protocol: `{ error: { code, message, details? } }`. */
export type ApiErrorCode =
  | "validation_error"
  | "invalid_json"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "upstream_error"
  | "internal_error"
  | "network_error"
  | "unknown";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type FlowErrorKind =
  | "user_rejected"
  | "reverted"
  | "api"
  | "network"
  | "invalid_input"
  | "unknown";

/** Serializable, display-ready error stored in machine context. */
export interface FlowError {
  kind: FlowErrorKind;
  message: string;
  /** Contract custom error name or API error code. */
  code?: string;
  status?: number;
  details?: unknown;
}

/** Plain-English text for the protocol's custom errors. */
const REVERT_MESSAGES: Record<string, string> = {
  Account__InsufficientColValue: "Not enough collateral value for that amount.",
  Account__LoanMismatch: "This account's loan uses a different pool or collateral asset.",
  Account__InvalidCreditor: "That lending pool isn't registered.",
  Account__CoreNotActivated:
    "The Hyperliquid Core account isn't activated yet. Bridge funds to spot first (1 USDC activation fee).",
  Account__InsufficientCoreBalance: "Not enough free balance on Hyperliquid Core for that amount.",
  Account__InLiquidation: "The account is being liquidated.",
  Account__ZeroAmount: "Amount must be greater than zero.",
  Creditor__InsufficientColValue: "That would exceed the maximum loan-to-value.",
  Creditor__AvailableAssetsExceeded: "The pool doesn't have that much idle USDC to lend right now.",
  Creditor__BorrowCapExceeded: "The pool's borrow cap would be exceeded.",
  Creditor__DepositCapExceeded: "The pool's deposit cap would be exceeded.",
  Creditor__InLiquidation: "The account is being liquidated.",
  Creditor__InvalidRepayment: "Repayment is zero or larger than the debt.",
  ERC20InsufficientBalance: "Insufficient token balance.",
  ERC20InsufficientAllowance: "Token allowance is too low.",
  ERC4626ExceededMaxDeposit: "That exceeds the pool's maximum deposit.",
  ERC4626ExceededMaxWithdraw: "The pool only has less than that idle right now; try a smaller amount.",
  ERC4626ExceededMaxRedeem: "The pool only has less than that idle right now; try a smaller amount.",
  OwnableUnauthorizedAccount: "Only the account owner can do that.",
  CoreWriterLib__EvmAmountTooSmall: "Amount is too small to bridge.",
};

export function isUserRejection(e: unknown): boolean {
  if (e instanceof BaseError) {
    if (e.walk((x) => x instanceof UserRejectedRequestError)) return true;
  }
  const err = e as { code?: number | string; name?: string; message?: string } | null;
  return (
    err?.code === 4001 ||
    err?.code === "ACTION_REJECTED" ||
    err?.name === "UserRejectedRequestError" ||
    /user (rejected|denied)/i.test(err?.message ?? "")
  );
}

export function toFlowError(e: unknown): FlowError {
  if (isUserRejection(e)) {
    return { kind: "user_rejected", message: "You rejected the request in your wallet." };
  }
  if (e instanceof ApiError) {
    return {
      kind: e.code === "network_error" ? "network" : "api",
      message: e.message,
      code: e.code,
      status: e.status,
      details: e.details,
    };
  }
  if (e instanceof BaseError) {
    const revert = e.walk((x) => x instanceof ContractFunctionRevertedError) as
      | ContractFunctionRevertedError
      | null;
    if (revert) {
      const name = revert.data?.errorName;
      const reason = revert.reason;
      return {
        kind: "reverted",
        code: name,
        message:
          (name && REVERT_MESSAGES[name]) ||
          (name ? `Transaction would revert: ${name}` : reason ? `Transaction would revert: ${reason}` : "Transaction would revert."),
      };
    }
    return { kind: "unknown", message: e.shortMessage };
  }
  if (e instanceof Error) return { kind: "unknown", message: e.message };
  return { kind: "unknown", message: String(e) };
}

export const invalidInput = (message: string): FlowError => ({ kind: "invalid_input", message });
