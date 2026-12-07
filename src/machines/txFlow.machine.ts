import type { Hex } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { isUserRejection, toFlowError, type FlowError } from "@/lib/errors";
import { evmChain } from "@/config/network";
import { newToastId, toast, type ToastStep } from "@/store/toast";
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

/** Per-step status for the toast: earlier steps succeeded, the current one is pending or failed, later ones wait. */
function stepList(context: TxFlowContext, current: "pending" | "failed"): ToastStep[] | undefined {
  if (context.steps.length < 2) return undefined;
  return context.steps.map((st, i) => ({
    label: st.label,
    state: i < context.index ? "success" : i === context.index ? current : "waiting",
  }));
}

export interface TxFlowInput {
  label?: string;
  /** Reuse a toast owned by a parent flow instead of opening a new one. */
  toastId?: string;
  plan?: () => Promise<TxStep[]>;
  /** Leave the toast pending on success; the caller settles it once the follow-up (e.g. a Core bridge) lands. */
  deferSuccess?: boolean;
  /** Shown while the toast is deferred. */
  deferMessage?: string;
}

export type TxFlowOutput =
  | { status: "success"; hashes: Hex[] }
  | { status: "cancelled"; hashes: Hex[] };

export interface TxFlowContext {
  label: string;
  toastId: string;
  deferSuccess: boolean;
  deferMessage: string;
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
    toastPending: ({ context }, params: { message: string }) => {
      const multi = context.steps.length > 1;
      toast.pending(context.toastId, {
        title: context.label || "Transaction",
        message: multi ? `Step ${context.index + 1} of ${context.steps.length}: ${params.message}` : params.message,
        steps: stepList(context, "pending"),
      });
    },
    toastFailure: ({ context }) =>
      toast.error(context.toastId, {
        title: `${context.label || "Transaction"} failed`,
        message: context.error?.message,
        steps: stepList(context, "failed"),
      }),
    toastSuccess: ({ context }) =>
      context.deferSuccess
        ? toast.pending(context.toastId, { title: context.label || "Transaction", message: context.deferMessage })
        : toast.success(context.toastId, {
        title: `${context.label || "Transaction"} succeeded`,
        steps: context.steps.length > 1 ? context.steps.map((st) => ({ label: st.label, state: "success" as const })) : undefined,
      }),
    toastDismiss: ({ context }) => toast.dismiss(context.toastId),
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
    toastId: input.toastId ?? newToastId(),
    deferSuccess: input.deferSuccess ?? false,
    deferMessage: input.deferMessage ?? "Confirmed. Waiting for the funds to arrive…",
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
      entry: ["clearError", { type: "toastPending", params: { message: "Preparing…" } }],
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
          entry: ["clearError", { type: "toastPending", params: { message: "Checking network…" } }],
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
          entry: { type: "toastPending", params: { message: "Confirm in your wallet" } },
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
          entry: { type: "toastPending", params: { message: "Waiting for confirmation…" } },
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
      entry: "toastDismiss",
      always: "cancelled",
    },
    failed: {
      entry: "toastFailure",
      always: "aborted",
    },
    // Ends like `cancelled` but leaves the failure toast on screen.
    aborted: {
      type: "final",
      entry: assign({ outcome: ({ context }) => ({ status: "cancelled", hashes: context.hashes }) as TxFlowOutput }),
    },
    success: {
      type: "final",
      entry: [
        assign({ outcome: ({ context }) => ({ status: "success", hashes: context.hashes }) as TxFlowOutput }),
        "toastSuccess",
      ],
    },
    cancelled: {
      type: "final",
      entry: [
        assign({ outcome: ({ context }) => ({ status: "cancelled", hashes: context.hashes }) as TxFlowOutput }),
        "toastDismiss",
      ],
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
