import type { Address } from "viem";

/** Token decimals (USDC on HyperEVM is 6, MockBTC is 8). */
export const USDC_DECIMALS = 6;
export const BTC_DECIMALS = 8;
export const RAY_DECIMALS = 27;
/** Oracle prices are USD per whole token, scaled by 1e18. */
export const ORACLE_PRICE_DECIMALS = 18;
export const BPS = 10_000;

/**
 * Hyperliquid charges 1 USDC (on Core) to activate an account the first time funds are bridged to it.
 * It is taken out of that first bridged amount, so the first deposit must exceed it.
 */
export const CORE_ACTIVATION_FEE_USDC = "1";
/** Hyperliquid rejects orders below this notional. */
export const HL_MIN_ORDER_NOTIONAL_USDC = "10";
/** be-protocol requires free margin of notional / leverage plus this buffer before it fires a trigger. */
export const TRIGGER_MARGIN_BUFFER = "0.02";
/** Agents expire on Hyperliquid (default 90 days, max 180). We set the expiry explicitly in the approval name. */
export const AGENT_VALID_DAYS = 90;

/** HyperEVM precompile: `coreUserExists(address) -> bool`. */
export const CORE_USER_EXISTS_PRECOMPILE: Address = "0x0000000000000000000000000000000000000810";

export const POLL = {
  market: 15_000,
  account: 10_000,
  hlState: 5_000,
  triggers: 5_000,
  agent: 5_000,
  /** How often we re-check that a cross-layer movement (bridge, spot<->perp) has landed. */
  landing: 3_000,
  landingTimeout: 3 * 60_000,
  agentApproval: 3_000,
  agentApprovalTimeout: 2 * 60_000,
  /** Commands are picked up by the backend within a couple of seconds; it fails any it can't run within 5 minutes. */
  command: 1_000,
  commandTimeout: 2 * 60_000,
} as const;

/** Mirrors api-protocol/src/constants.ts. Keep in sync. */
export const SIGNED_ACTIONS = {
  agentCreate: "agent:create",
  agentDelete: "agent:delete",
  triggerCreate: "trigger:create",
  triggerUpdate: "trigger:update",
  triggerDelete: "trigger:delete",
  commandCreate: "command:create",
  faucetDrip: "faucet:drip",
} as const;
export type SignedAction = (typeof SIGNED_ACTIONS)[keyof typeof SIGNED_ACTIONS];

export const EIP712 = { name: "AgentProtocol", version: "1" } as const;

/** Mirrors api-protocol TRIGGER_LIMITS / DECIMAL_STRING_PATTERN. */
export const TRIGGER_LIMITS = {
  maxLeverage: 100,
  maxSlippageBps: 1_000,
  defaultSlippageBps: 100,
  maxPct: 10_000,
  moveBps: { min: 1, max: 10_000 },
  moveWindowMs: { min: 100, max: 3_600_000 },
} as const;
export const API_DECIMAL_PATTERN = /^\d{1,20}(\.\d{1,12})?$/;

/** Block range per eth_getLogs request. The public HyperEVM RPC caps the range. */
export const LOG_SCAN_CHUNK = 1_000n;
/** How far back to scan for CreateAccount events when VITE_FACTORY_FROM_BLOCK is unset. */
export const LOG_SCAN_DEFAULT_LOOKBACK = 50_000n;
