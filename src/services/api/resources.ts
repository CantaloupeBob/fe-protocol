import type { Address } from "viem";
import { ApiError } from "@/lib/errors";
import { apiRequest } from "./client";

export interface AgentDto {
  id: string;
  userAddress: Address;
  accountAddress: Address;
  /** The address to approve on Hyperliquid via `Account.enableTradingOnHlCore`. */
  agentAddress: Address;
  /** The name to pass to `enableTradingOnHlCore` (we append a valid_until suffix). */
  name: string;
  status: "active" | "revoked";
  createdAt: string;
  revokedAt: string | null;
}

/** `GET /v1/agents` also checks Hyperliquid's `extraAgents` for the Account. */
export interface AgentWithApproval extends AgentDto {
  approved: boolean;
}

export type TriggerStatus = "active" | "executing" | "executed" | "failed" | "cancelled" | "expired";

export type TriggerCondition =
  | { type: "price"; triggerPrice: string; direction: "above" | "below" }
  | { type: "price_move"; moveBps: number; windowMs: number; direction: "up" | "down" };

export interface TriggerDto {
  id: string;
  userAddress: Address;
  accountAddress: Address;
  agentId: string;
  status: TriggerStatus;
  asset: string;
  isLong: boolean;
  /** Notional USDC, not margin. */
  sizeUsdc: string;
  leverage: number;
  marginMode: "cross" | "isolated";
  reduceOnly: boolean;
  maxSlippageBps: number;
  takeProfitPct: number | null;
  stopLossPct: number | null;
  condition: TriggerCondition;
  expiresAt: string | null;
  version: number;
  triggeredAt: string | null;
  executedAt: string | null;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  cancelledAt: string | null;
}

export interface CreateTriggerBody {
  accountAddress: Address;
  asset: string;
  isLong: boolean;
  sizeUsdc: string;
  leverage: number;
  marginMode: "cross" | "isolated";
  reduceOnly: boolean;
  maxSlippageBps: number;
  takeProfitPct: number | null;
  stopLossPct: number | null;
  expiresAt: string | null;
  condition: TriggerCondition;
}

/** The Account's live agent, or null if it has none (the API answers 404 for that). */
export async function getAgent(accountAddress: Address, signal?: AbortSignal): Promise<AgentWithApproval | null> {
  try {
    const { agent } = await apiRequest<{ agent: AgentWithApproval }>("GET", "/v1/agents", {
      query: { accountAddress },
      signal,
    });
    return agent;
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null;
    throw e;
  }
}

export async function listTriggers(
  userAddress: Address,
  accountAddress?: Address,
  signal?: AbortSignal,
): Promise<TriggerDto[]> {
  const { triggers } = await apiRequest<{ triggers: TriggerDto[] }>("GET", "/v1/triggers", {
    query: { userAddress, accountAddress },
    signal,
  });
  return triggers;
}

export interface FaucetResponse {
  txHash: `0x${string}`;
  /** Whole tokens dripped, e.g. "0.1". */
  amount: string;
  /** ISO time the address may drip again. */
  nextEligibleAt?: string;
}

export interface AccountDto {
  address: Address;
  ownerAddress: Address;
  createdAt: string | null;
  /** false when the API couldn't reach HyperEVM to re-check ownership. */
  verified: boolean;
}

/** The owner's Accounts from the API, which reads the Ponder index (idx-protocol). */
export async function listAccountsApi(ownerAddress: Address, signal?: AbortSignal): Promise<AccountDto[]> {
  const { accounts } = await apiRequest<{ accounts: AccountDto[] }>("GET", "/v1/accounts", {
    query: { ownerAddress },
    signal,
  });
  return accounts;
}

export type CommandStatus = "pending" | "running" | "done" | "failed";

/** What a user can ask the Account's agent to do right now. `accountAddress` is added by `commandSpec`. */
export type CommandRequest =
  | {
      type: "open_position";
      asset: string;
      isLong: boolean;
      /** Notional USDC, not margin. */
      sizeUsdc: string;
      leverage: number;
      marginMode: "cross" | "isolated";
      maxSlippageBps: number;
      takeProfitPct: number | null;
      stopLossPct: number | null;
    }
  | { type: "close_position"; asset: string; percent: number; maxSlippageBps: number; cancelOrders: boolean }
  | { type: "cancel_orders"; asset: string | null }
  | { type: "transfer"; direction: "spot_to_perp" | "perp_to_spot"; amountUsdc: string };

export interface CommandDto {
  id: string;
  userAddress: Address;
  accountAddress: Address;
  agentId: string;
  type: CommandRequest["type"];
  params: Record<string, unknown>;
  status: CommandStatus;
  /** Written by the backend on success. Always has `summary`. */
  result: ({ summary: string } & Record<string, unknown>) | null;
  /** Written by the backend on failure: a sentence meant for the user. */
  error: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export async function getCommand(id: string, signal?: AbortSignal): Promise<CommandDto> {
  const { command } = await apiRequest<{ command: CommandDto }>("GET", `/v1/commands/${id}`, { signal });
  return command;
}

export async function listCommands(
  userAddress: Address,
  accountAddress?: Address,
  signal?: AbortSignal,
): Promise<CommandDto[]> {
  const { commands } = await apiRequest<{ commands: CommandDto[] }>("GET", "/v1/commands", {
    query: { userAddress, accountAddress, limit: "20" },
    signal,
  });
  return commands;
}
