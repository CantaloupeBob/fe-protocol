import type { Address } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { erc20Abi } from "@/abi";
import { dec } from "@/lib/decimal";
import type { FundsBaseline, MoveKind } from "@/domain/funds";
import { MOVE_LABELS, planMove } from "@/domain/moves";
import { readFundsBaseline, waitForLanding } from "@/services/fundsFlow";
import { publicClient } from "@/services/chain/client";
import type { ProtocolAddresses } from "@/services/chain/protocol";
import { connectedAddress } from "@/services/chain/tx";
import { toast, newToastId } from "@/store/toast";
import { useTransitStore } from "@/store/transit";
import { txFlowMachine } from "./txFlow.machine";

/**
 * Moves USDC one hop along evm <-> Core spot <-> Core perp and doesn't call it done until the money is visible
 * where it's supposed to be, because Core actions land asynchronously after the EVM transaction confirms:
 *
 *   snapshotting -> submitting (txFlow: approve? + owner tx) -> landing (poll balances) -> landed
 *                                                                         \-> delayed (still in transit; RETRY keeps watching)
 *
 * Progress is mirrored to the persisted transit ledger so the funds panel can say "X USDC in transit" even
 * after a reload.
 */

export interface FundsMoveInput {
  addrs: ProtocolAddresses;
  account: Address;
  kind: MoveKind;
  /** Whole USDC. */
  amount: string;
}

export interface FundsMoveContext extends FundsMoveInput {
  moveId: string;
  baseline?: FundsBaseline;
  error?: string;
}

export type FundsMoveEvent = { type: "RETRY" } | { type: "CLOSE" };

const ledger = () => useTransitStore.getState();

export const fundsMoveMachine = setup({
  types: {
    context: {} as FundsMoveContext,
    events: {} as FundsMoveEvent,
    input: {} as FundsMoveInput,
  },
  actors: {
    readBaseline: fromPromise(
      async ({ input }: { input: { addrs: ProtocolAddresses; account: Address } }) =>
        readFundsBaseline(input.addrs, connectedAddress(), input.account),
    ),
    move: txFlowMachine,
    watchLanding: fromPromise(
      async ({
        input,
        signal,
      }: {
        input: { addrs: ProtocolAddresses; account: Address; kind: MoveKind; baseline: FundsBaseline };
        signal: AbortSignal;
      }) => waitForLanding({ ...input, owner: connectedAddress() }, signal),
    ),
  },
  actions: {
    track: ({ context }) =>
      ledger().track({
        id: context.moveId,
        account: context.account,
        kind: context.kind,
        amount: context.amount,
        startedAt: Date.now(),
        status: "submitted",
      }),
    markLanding: ({ context, event }) => {
      const hashes = (event as unknown as { output?: { hashes?: `0x${string}`[] } }).output?.hashes;
      ledger().update(context.moveId, { status: "landing", txHash: hashes?.[hashes.length - 1] });
    },
    markLanded: ({ context }) => {
      ledger().update(context.moveId, { status: "landed" });
      toast.success(newToastId(), { title: `${MOVE_LABELS[context.kind]}: funds arrived` });
    },
    markDelayed: ({ context }) =>
      ledger().update(context.moveId, {
        status: "delayed",
        note: "The transaction confirmed but the funds haven't shown up yet. They're in transit, not lost.",
      }),
    toastFailure: ({ context }) =>
      toast.error(newToastId(), { title: `${MOVE_LABELS[context.kind]} failed`, message: context.error }),
    recordError: assign({
      error: ({ event }) => {
        const e = (event as unknown as { error: unknown }).error;
        return e instanceof Error ? e.message : String(e);
      },
    }),
  },
}).createMachine({
  id: "fundsMove",
  context: ({ input }) => ({ ...input, moveId: crypto.randomUUID() }),
  initial: "snapshotting",
  states: {
    snapshotting: {
      invoke: {
        src: "readBaseline",
        input: ({ context }) => ({ addrs: context.addrs, account: context.account }),
        onDone: { target: "submitting", actions: assign({ baseline: ({ event }) => event.output }) },
        onError: { target: "failed", actions: "recordError" },
      },
    },
    submitting: {
      invoke: {
        id: "moveTx",
        src: "move",
        input: ({ context }) => ({
          label: MOVE_LABELS[context.kind],
          plan: async () => {
            const owner = connectedAddress();
            const allowance = await publicClient.readContract({
              address: context.addrs.usdc,
              abi: erc20Abi,
              functionName: "allowance",
              args: [owner, context.account],
            });
            return planMove(context.kind, { account: context.account, usdc: context.addrs.usdc }, dec(context.amount), allowance);
          },
        }),
        onDone: [
          { guard: ({ event }) => event.output.status === "success", target: "landing", actions: ["track", "markLanding"] },
          { target: "cancelled" },
        ],
      },
    },
    landing: {
      invoke: {
        src: "watchLanding",
        input: ({ context }) => ({
          addrs: context.addrs,
          account: context.account,
          kind: context.kind,
          baseline: context.baseline!,
        }),
        onDone: { target: "landed", actions: "markLanded" },
        onError: { target: "delayed", actions: "markDelayed" },
      },
    },
    delayed: {
      on: { RETRY: "landing", CLOSE: "closed" },
    },
    landed: { type: "final" },
    cancelled: { type: "final" },
    closed: { type: "final" },
    failed: { entry: "toastFailure", always: "closed" },
  },
});

export type FundsMoveActor = ActorRefFrom<typeof fundsMoveMachine>;
export type FundsMoveSnapshot = SnapshotFrom<typeof fundsMoveMachine>;
