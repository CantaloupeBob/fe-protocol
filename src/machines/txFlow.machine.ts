import type { Hex } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { isUserRejection, toFlowError, type FlowError } from "@/lib/errors";
import { evmChain } from "@/config/network";
import {
  ensureChain,
  sendCall,
  simulateCall,
  waitForReceipt,
  type ContractCall,
  type TxStep,
} from "@/services/chain/tx";

/**
 * An interactive "run these transactions in order" workflow. Used for every on-chain user flow
 * (create account, deposit, borrow, repay, move funds, approve agent) so they all share the same
 * edge-case handling:
 *
 *   planning -> [ switchingChain -> simulating -> awaitingSignature -> confirming ] per step -> success
 *
 * - `planning` reads fresh state (allowances...) and decides which steps are needed, so an approval that is already
 *   in place is skipped, and a retry after a failed 2nd step never re-asks for the 1st.
 * - Every step is simulated first, so a revert becomes a readable message *before* the wallet prompt.
 * - A rejected prompt (`rejected`) is not an error: the user can retry or cancel.
 * - A transaction that was sent but whose confirmation wait failed (RPC hiccup, timeout) resumes at `confirming`
 *   with the same hash on retry, instead of sending a second transaction.
 */

export interface TxFlowInput {
  label?: string;
  plan?: () => Promise<TxStep[]>;
}

export type TxFlowOutput =
  | { status: "success"; hashes: Hex[] }
  | { status: "cancelled"; hashes: Hex[] };

export interface TxFlowContext {
  label: string;
  plan?: () => Promise<TxStep[]>;
  steps: TxStep[];
  index: number;
  /** Confirmed transaction hashes, in order. */
  hashes: Hex[];
  /** Hash of the step currently in flight. */
  pendingHash?: Hex;
  error?: FlowError;
  resume: "chain" | "confirm";
  outcome?: TxFlowOutput;
}

export type TxFlowEvent =
  | { type: "START"; label: string; plan: () => Promise<TxStep[]> }
  | { type: "RETRY" }
  | { type: "CANCEL" };

export const txFlowMachine = setup({
  types: {
    context: {} as TxFlowContext,
    events: {} as TxFlowEvent,
    input: {} as TxFlowInput,
    output: {} as TxFlowOutput,
  },
  actors: {
    plan: fromPromise(async ({ input }: { input: () => Promise<TxStep[]> }) => input()),
    ensureChain: fromPromise(async () => {
      await ensureChain(evmChain.id);
      return null;
    }),
    simulate: fromPromise(async ({ input }: { input: ContractCall }) => {
      await simulateCall(input);
      return null;
    }),
    send: fromPromise(async ({ input }: { input: ContractCall }) => sendCall(input)),
    confirm: fromPromise(async ({ input }: { input: Hex }) => {
      await waitForReceipt(input);
      return input;
    }),
  },
  actions: {
    recordError: assign(({ event }, params: { resume: "chain" | "confirm" }) => ({
      error: toFlowError((event as unknown as { error: unknown }).error),
      resume: params.resume,
    })),
    clearError: assign({ error: () => undefined }),
    recordHash: assign({ pendingHash: ({ event }) => (event as unknown as { output: Hex }).output }),
    finishStep: assign({
      hashes: ({ context }) => (context.pendingHash ? [...context.hashes, context.pendingHash] : context.hashes),
      pendingHash: () => undefined,
    }),
  },
  guards: {
    hasPlan: ({ context }) => !!context.plan,
    planIsEmpty: ({ event }) => ((event as unknown as { output: TxStep[] }).output ?? []).length === 0,
    hasMoreSteps: ({ context }) => context.index + 1 < context.steps.length,
    userRejected: ({ event }) => isUserRejection((event as unknown as { error: unknown }).error),
    resumeAtConfirm: ({ context }) => context.resume === "confirm" && !!context.pendingHash,
  },
}).createMachine({
  id: "txFlow",
  context: ({ input }) => ({
    label: input.label ?? "",
    plan: input.plan,
    steps: [],
    index: 0,
    hashes: [],
    resume: "chain",
  }),
  initial: "init",
  output: ({ context }) => context.outcome!,
  states: {
    init: {
      always: [{ guard: "hasPlan", target: "planning" }, { target: "idle" }],
    },
    idle: {
      on: {
        START: {
          target: "planning",
          actions: assign({ label: ({ event }) => event.label, plan: ({ event }) => event.plan }),
        },
      },
    },
    planning: {
      entry: "clearError",
      invoke: {
        src: "plan",
        input: ({ context }) => context.plan!,
        onDone: [
          { guard: "planIsEmpty", target: "success" },
          {
            target: "running",
            actions: assign({
              steps: ({ event }) => event.output,
              index: () => 0,
              hashes: () => [],
              pendingHash: () => undefined,
            }),
          },
        ],
        onError: { target: "failed", actions: { type: "recordError", params: { resume: "chain" } } },
      },
    },
    running: {
      initial: "switchingChain",
      states: {
        switchingChain: {
          entry: "clearError",
          invoke: {
            src: "ensureChain",
            onDone: "simulating",
            onError: [
              { guard: "userRejected", target: "#txFlow.rejected", actions: { type: "recordError", params: { resume: "chain" } } },
              { target: "#txFlow.failed", actions: { type: "recordError", params: { resume: "chain" } } },
            ],
          },
        },
        simulating: {
          invoke: {
            src: "simulate",
            input: ({ context }) => context.steps[context.index]!.call,
            onDone: "awaitingSignature",
            onError: { target: "#txFlow.failed", actions: { type: "recordError", params: { resume: "chain" } } },
          },
        },
        awaitingSignature: {
          invoke: {
            src: "send",
            input: ({ context }) => context.steps[context.index]!.call,
            onDone: { target: "confirming", actions: "recordHash" },
            onError: [
              { guard: "userRejected", target: "#txFlow.rejected", actions: { type: "recordError", params: { resume: "chain" } } },
              { target: "#txFlow.failed", actions: { type: "recordError", params: { resume: "chain" } } },
            ],
          },
        },
        confirming: {
          invoke: {
            src: "confirm",
            input: ({ context }) => context.pendingHash!,
            onDone: { target: "stepDone", actions: "finishStep" },
            onError: { target: "#txFlow.failed", actions: { type: "recordError", params: { resume: "confirm" } } },
          },
        },
        stepDone: {
          always: [
            { guard: "hasMoreSteps", target: "switchingChain", actions: assign({ index: ({ context }) => context.index + 1 }) },
            { target: "#txFlow.success" },
          ],
        },
      },
    },
    rejected: {
      on: {
        RETRY: { target: "running.switchingChain" },
        CANCEL: "cancelled",
      },
    },
    failed: {
      on: {
        RETRY: [
          { guard: "resumeAtConfirm", target: "running.confirming" },
          { target: "running.switchingChain" },
        ],
        CANCEL: "cancelled",
      },
    },
    success: {
      type: "final",
      entry: assign({ outcome: ({ context }) => ({ status: "success", hashes: context.hashes }) as TxFlowOutput }),
    },
    cancelled: {
      type: "final",
      entry: assign({ outcome: ({ context }) => ({ status: "cancelled", hashes: context.hashes }) as TxFlowOutput }),
    },
  },
});

export type TxFlowActor = ActorRefFrom<typeof txFlowMachine>;
export type TxFlowSnapshot = SnapshotFrom<typeof txFlowMachine>;

/** Human phase for the UI. */
export function describeTxFlow(s: TxFlowSnapshot): { phase: string; step?: string; progress?: string } {
  const step = s.context.steps[s.context.index]?.label;
  const progress = s.context.steps.length > 1 ? `Step ${s.context.index + 1} of ${s.context.steps.length}` : undefined;
  const v = typeof s.value === "string" ? s.value : Object.keys(s.value)[0];
  if (v === "running") {
    const inner = (s.value as { running: string }).running;
    const phase: Record<string, string> = {
      switchingChain: "Checking network",
      simulating: "Checking the transaction",
      awaitingSignature: "Confirm in your wallet",
      confirming: "Waiting for confirmation",
      stepDone: "Step complete",
    };
    return { phase: phase[inner] ?? inner, step, progress };
  }
  const phase: Record<string, string> = {
    init: "",
    idle: "",
    planning: "Preparing",
    rejected: "Rejected in wallet",
    failed: "Failed",
    success: "Done",
    cancelled: "Cancelled",
  };
  return { phase: phase[v ?? ""] ?? "", step, progress };
}
