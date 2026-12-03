import type { Address } from "viem";
import { AGENT_VALID_DAYS, POLL, SIGNED_ACTIONS } from "@/config/constants";
import { accountAbi } from "@/abi";
import { getAgent, type AgentDto, type AgentWithApproval } from "@/services/api/resources";
import type { TxStep } from "@/services/chain/tx";

/** The name registered with Hyperliquid for the agent. `valid_until` is how Hyperliquid expresses an expiry. */
export function approvalName(agentName: string, now: number, days = AGENT_VALID_DAYS): string {
  return `${agentName} valid_until ${now + days * 24 * 60 * 60 * 1000}`;
}

/** `Account.enableTradingOnHlCore(agent, name)`: the Account (not the owner's EOA) approves the agent on Core. */
export function approvalStep(account: Address, agent: Pick<AgentDto, "agentAddress" | "name">, now = Date.now()): TxStep {
  return {
    id: "enable-trading",
    label: "Approve your agent on Hyperliquid",
    call: {
      address: account,
      abi: accountAbi,
      functionName: "enableTradingOnHlCore",
      args: [agent.agentAddress, approvalName(agent.name, now)],
    },
  };
}

export const createAgentSpec = (account: Address) =>
  ({
    method: "POST",
    path: "/v1/agents",
    action: SIGNED_ACTIONS.agentCreate,
    body: { accountAddress: account },
  }) as const;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("aborted", "AbortError"));
    });
  });

/**
 * `Account.enableTradingOnHlCore` only *submits* the approval to HyperCore (CoreWriter is asynchronous), so after the
 * EVM transaction confirms we wait for api-protocol's `extraAgents` check to see it.
 */
export async function waitForAgentApproval(
  account: Address,
  signal: AbortSignal,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<AgentWithApproval> {
  const interval = opts.intervalMs ?? POLL.agentApproval;
  const deadline = Date.now() + (opts.timeoutMs ?? POLL.agentApprovalTimeout);
  while (Date.now() < deadline) {
    const agent = await getAgent(account, signal).catch(() => null);
    if (agent?.approved) return agent;
    await sleep(interval, signal);
  }
  throw new Error("Hyperliquid hasn't confirmed the approval yet");
}
