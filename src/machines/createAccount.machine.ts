import type { Address } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { accountFactoryAbi } from "@/abi";
import { toFlowError, type FlowError } from "@/lib/errors";
import { accountFromCreateTx } from "@/services/chain/accounts";
import type { ProtocolAddresses } from "@/services/chain/protocol";
import { useSessionStore } from "@/store/session";
import { txFlowMachine } from "./txFlow.machine";

/**
 * Create a protocol Account (the contract that holds collateral, owns the loan, and *is* the user's Hyperliquid
 * account):
 *
 *   idle --CREATE--> creating (txFlow: factory.createAccount) --> resolving (read the new address from the log) --> done
 *
 * `resolving` is separate from `creating` so that if the transaction succeeded but reading the receipt failed,
 * RETRY re-reads the receipt instead of creating a second Account.
 */

export interface CreateAccountInput {
  owner: Address;
  addrs: ProtocolAddresses;
}

export interface CreateAccountContext extends CreateAccountInput {
  txHash?: `0x${string}`;
  account?: Address;
  error?: FlowError;
}

export type CreateAccountEvent = { type: "CREATE" } | { type: "RETRY" } | { type: "RESET" };

export const createAccountMachine = setup({
  types: {
    context: {} as CreateAccountContext,
    events: {} as CreateAccountEvent,
    input: {} as CreateAccountInput,
  },
  actors: {
    createTx: txFlowMachine,
    resolve: fromPromise(
      async ({ input }: { input: { factory: Address; hash: `0x${string}` } }) =>
        accountFromCreateTx(input.factory, input.hash),
    ),
  },
  actions: {
    remember: ({ context, event }) => {
      const account = (event as unknown as { output: Address }).output;
      const store = useSessionStore.getState();
      store.rememberAccounts(context.owner, [account]);
      store.selectAccount(context.owner, account);
    },
  },
}).createMachine({
  id: "createAccount",
  context: ({ input }) => input,
  initial: "idle",
  states: {
    idle: { on: { CREATE: "creating" } },
    creating: {
      invoke: {
        id: "createTx",
        src: "createTx",
        input: ({ context }) => ({
          label: "Create account",
          plan: async () => [
            {
              id: "create-account",
              label: "Create your Account",
              call: { address: context.addrs.factory, abi: accountFactoryAbi, functionName: "createAccount" },
            },
          ],
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.status === "success" && event.output.hashes.length > 0,
            target: "resolving",
            actions: assign({ txHash: ({ event }) => event.output.hashes[event.output.hashes.length - 1] }),
          },
          { target: "idle" },
        ],
      },
    },
    resolving: {
      invoke: {
        src: "resolve",
        input: ({ context }) => ({ factory: context.addrs.factory, hash: context.txHash! }),
        onDone: {
          target: "done",
          actions: [assign({ account: ({ event }) => event.output }), "remember"],
        },
        onError: { target: "resolveFailed", actions: assign({ error: ({ event }) => toFlowError(event.error) }) },
      },
    },
    resolveFailed: { on: { RETRY: "resolving" } },
    done: { on: { RESET: "idle" } },
  },
});

export type CreateAccountActor = ActorRefFrom<typeof createAccountMachine>;
export type CreateAccountSnapshot = SnapshotFrom<typeof createAccountMachine>;
