import type { Address } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import type { AgentWithApproval } from "@/services/api/resources";
import { approvalStep, createAgentSpec, waitForAgentApproval } from "@/services/agentFlow";
import { signedRequestMachine } from "./signedRequest.machine";
import { txFlowMachine } from "./txFlow.machine";

/**
 * "Enable trading" for an Account: get an agent from the API, have the Account approve it on Hyperliquid, and
 * wait until Hyperliquid reports it approved.
 *
 * Resting states are *derived from observed server/chain truth* (`OBSERVE`), not from what this session did, so a
 * reload, a second tab, an expired agent or a revoked approval all land in the right state:
 *
 *   loading -> awaitingActivation  Core account doesn't exist yet: approving would be a no-op. Bridge funds first.
 *           -> needsAgent          Core is active, API has no live agent for the Account
 *           -> needsApproval       API has an agent but Hyperliquid doesn't list it (never approved, or expired)
 *           -> ready               Hyperliquid lists it
 *
 * Workflow states (user actions in flight):
 *   creatingAgent       signed POST /v1/agents, then straight on to approving (child: signedRequestMachine)
 *   approving           Account.enableTradingOnHlCore transaction     (child: txFlowMachine)
 *   awaitingHlApproval  CoreWriter is async; poll until approved
 *   approvalDelayed     polling timed out; the tx succeeded, Hyperliquid is just slow. Keep waiting or resend.
 */

export interface AgentObservation {
  /** undefined while loading. */
  coreActive: boolean | undefined;
  /** undefined while loading, null when the Account has no live agent. */
  agent: AgentWithApproval | null | undefined;
}

export interface AgentContext {
  account: Address;
  obs: AgentObservation;
  /** Agent we just created, until the API read catches up. */
  created?: AgentWithApproval;
  refetch: () => void;
}

export interface AgentInput {
  account: Address;
  refetch: () => void;
}

export type AgentEvent =
  | { type: "OBSERVE"; obs: AgentObservation }
  | { type: "CREATE" }
  | { type: "APPROVE" }
  | { type: "RETRY" };

export const effectiveAgent = (c: Pick<AgentContext, "obs" | "created">) => c.obs.agent ?? c.created ?? null;

export const agentMachine = setup({
  types: {
    context: {} as AgentContext,
    events: {} as AgentEvent,
    input: {} as AgentInput,
  },
  actors: {
    createAgent: signedRequestMachine,
    approveTx: txFlowMachine,
    pollApproval: fromPromise(
      async ({ input, signal }: { input: { account: Address }; signal: AbortSignal }) =>
        waitForAgentApproval(input.account, signal),
    ),
  },
  actions: {
    observe: assign(({ context, event }) => {
      if (event.type !== "OBSERVE") return {};
      const created = event.obs.agent ? undefined : context.created;
      return { obs: event.obs, created };
    }),
    refetch: ({ context }) => context.refetch(),
    markApproved: assign(({ context }) => {
      const agent = effectiveAgent(context);
      if (!agent) return {};
      const approved = { ...agent, approved: true };
      return { obs: { ...context.obs, agent: approved }, created: undefined };
    }),
  },
  guards: {
    isLoading: ({ context }) => context.obs.coreActive === undefined || context.obs.agent === undefined,
    isApproved: ({ context }) => effectiveAgent(context)?.approved === true,
    isInactiveCore: ({ context }) => context.obs.coreActive === false,
    hasAgent: ({ context }) => effectiveAgent(context) !== null,
    observedApproved: ({ event }) => event.type === "OBSERVE" && event.obs.agent?.approved === true,
  },
}).createMachine({
  id: "agent",
  context: ({ input }) => ({
    account: input.account,
    obs: { coreActive: undefined, agent: undefined },
    refetch: input.refetch,
  }),
  initial: "observing",
  // Observations are always recorded; resting states additionally re-derive their state from them.
  on: { OBSERVE: { actions: "observe" } },
  states: {
    observing: {
      initial: "syncing",
      entry: "refetch",
      on: { OBSERVE: { target: ".syncing", actions: "observe" } },
      states: {
        syncing: {
          always: [
            { guard: "isLoading", target: "loading" },
            { guard: "isApproved", target: "ready" },
            { guard: "isInactiveCore", target: "awaitingActivation" },
            { guard: "hasAgent", target: "needsApproval" },
            { target: "needsAgent" },
          ],
        },
        loading: {},
        awaitingActivation: {},
        needsAgent: { on: { CREATE: "#agent.creatingAgent" } },
        needsApproval: { on: { APPROVE: "#agent.approving" } },
        ready: {},
      },
    },

    creatingAgent: {
      invoke: {
        id: "createAgent",
        src: "createAgent",
        input: ({ context }) => ({ label: "Create agent", spec: createAgentSpec(context.account) }),
        onDone: [
          {
            guard: ({ event }) => event.output.status === "success",
            // One step for the user: as soon as the agent exists, ask the Account to approve it.
            target: "approving",
            actions: assign({
              created: ({ event }) =>
                event.output.status === "success"
                  ? ({ ...(event.output.data as { agent: AgentWithApproval }).agent, approved: false } as AgentWithApproval)
                  : undefined,
            }),
          },
          { target: "observing" },
        ],
      },
    },

    approving: {
      invoke: {
        id: "approveTx",
        src: "approveTx",
        input: ({ context }) => {
          const agent = effectiveAgent(context)!;
          return {
            label: "Enable trading",
            plan: async () => [approvalStep(context.account, agent)],
          };
        },
        onDone: [
          { guard: ({ event }) => event.output.status === "success", target: "awaitingHlApproval" },
          { target: "observing" },
        ],
      },
    },

    awaitingHlApproval: {
      // The tx is mined but Hyperliquid applies CoreWriter actions asynchronously.
      on: {
        OBSERVE: [
          { guard: "observedApproved", target: "observing", actions: "observe" },
          { actions: "observe" },
        ],
      },
      invoke: {
        src: "pollApproval",
        input: ({ context }) => ({ account: context.account }),
        onDone: { target: "observing.ready", actions: ["markApproved", "refetch"] },
        onError: "approvalDelayed",
      },
    },

    approvalDelayed: {
      on: { RETRY: "awaitingHlApproval", APPROVE: "approving" },
    },
  },
});

export type AgentActor = ActorRefFrom<typeof agentMachine>;
export type AgentSnapshot = SnapshotFrom<typeof agentMachine>;

export type AgentStage =
  | "loading"
  | "awaitingActivation"
  | "needsAgent"
  | "needsApproval"
  | "ready"
  | "creatingAgent"
  | "approving"
  | "awaitingHlApproval"
  | "approvalDelayed";

export function agentStage(s: AgentSnapshot): AgentStage {
  const v = s.value;
  if (typeof v === "string") return v as AgentStage;
  return (v as { observing: string }).observing as AgentStage;
}
