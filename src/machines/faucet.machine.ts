import type { Address, Hex } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { SIGNED_ACTIONS } from "@/config/constants";
import { toFlowError, type FlowError } from "@/lib/errors";
import type { FaucetResponse } from "@/services/api/resources";
import { waitForReceipt } from "@/services/chain/tx";
import { newToastId, toast } from "@/store/toast";
import { signedRequestMachine } from "./signedRequest.machine";

/**
 * Faucet drip: the mock BTC token is owner-mint-only, so the backend mints it for us.
 *
 *   idle --DRIP--> requesting (signed POST /v1/faucet) --> confirming (wait for the mint tx) --> dripped
 *                        \-> idle (cancelled)                        \-> unconfirmed (mint was submitted; balance will update)
 *
 * 429 (cooldown) and 503 (faucet not configured on the API) come back as the API's own sentences.
 */

export interface FaucetInput {
  address: Address;
}

export interface FaucetContext {
  address: Address;
  toastId: string;
  result?: FaucetResponse;
  error?: FlowError;
}

export type FaucetEvent = { type: "DRIP" } | { type: "RESET" };

export const faucetMachine = setup({
  types: {
    context: {} as FaucetContext,
    events: {} as FaucetEvent,
    input: {} as FaucetInput,
  },
  actors: {
    drip: signedRequestMachine,
    confirm: fromPromise(async ({ input }: { input: Hex }) => waitForReceipt(input)),
  },
  actions: {
    toastConfirming: ({ context }) =>
      toast.pending(context.toastId, {
        title: "Request mBTC",
        message: "Mint sent. Waiting for confirmation…",
      }),
    toastDripped: ({ context }) =>
      toast.success(context.toastId, {
        title: `Received ${context.result?.amount ?? ""} mBTC`.replace("  ", " "),
      }),
    toastUnconfirmed: ({ context }) =>
      toast.error(context.toastId, {
        title: "Couldn't confirm the mint",
        message: "It was submitted; your balance will update when it lands.",
      }),
  },
}).createMachine({
  id: "faucet",
  context: ({ input }) => ({ address: input.address, toastId: newToastId() }),
  initial: "idle",
  states: {
    idle: { on: { DRIP: "requesting" } },
    requesting: {
      invoke: {
        id: "drip",
        src: "drip",
        input: ({ context }) => ({
          label: "Request mBTC",
          toastId: context.toastId,
          announceSuccess: false,
          spec: {
            method: "POST" as const,
            path: "/v1/faucet",
            action: SIGNED_ACTIONS.faucetDrip,
            body: { address: context.address },
          },
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.status === "success",
            target: "confirming",
            actions: assign({
              result: ({ event }) => (event.output.status === "success" ? (event.output.data as FaucetResponse) : undefined),
            }),
          },
          { target: "idle" },
        ],
      },
    },
    confirming: {
      entry: "toastConfirming",
      invoke: {
        src: "confirm",
        input: ({ context }) => context.result!.txHash,
        onDone: "dripped",
        onError: {
          target: "unconfirmed",
          actions: assign({ error: ({ event }) => toFlowError(event.error) }),
        },
      },
    },
    dripped: { entry: "toastDripped", on: { DRIP: "requesting", RESET: "idle" } },
    unconfirmed: { entry: "toastUnconfirmed", on: { DRIP: "requesting", RESET: "idle" } },
  },
});

export type FaucetActor = ActorRefFrom<typeof faucetMachine>;
export type FaucetSnapshot = SnapshotFrom<typeof faucetMachine>;
