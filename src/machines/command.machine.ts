import type { Address } from "viem";
import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import type { CommandDto, CommandRequest } from "@/services/api/resources";
import { commandSpec, waitForCommand } from "@/services/commandFlow";
import { signedRequestMachine } from "./signedRequest.machine";

/**
 * "Do this now" via the Account's agent (open / close / cancel / transfer). The API queues it; the backend executes.
 *
 *   submitting (EIP-712 signed POST /v1/commands) -> waiting (poll until the backend settles it) -> done | failed
 *                      \-> cancelled (user declined the signature)             \-> delayed (backend slow; keep waiting)
 *
 * `failed` is the *command* failing (e.g. "Insufficient free margin ..."), with the backend's sentence in `error`.
 * `delayed` is not a failure: the command is still queued and may yet run, so closing it is an explicit choice.
 */

export interface CommandInput {
  account: Address;
  request: CommandRequest;
}

export interface CommandContext extends CommandInput {
  command?: CommandDto;
}

export type CommandEvent = { type: "RETRY" } | { type: "CLOSE" };

export const commandMachine = setup({
  types: {
    context: {} as CommandContext,
    events: {} as CommandEvent,
    input: {} as CommandInput,
  },
  actors: {
    submit: signedRequestMachine,
    poll: fromPromise(async ({ input, signal }: { input: string; signal: AbortSignal }) => waitForCommand(input, signal)),
  },
}).createMachine({
  id: "command",
  context: ({ input }) => input,
  initial: "submitting",
  states: {
    submitting: {
      invoke: {
        id: "submit",
        src: "submit",
        input: ({ context }) => ({ spec: commandSpec(context.account, context.request) }),
        onDone: [
          {
            guard: ({ event }) => event.output.status === "success",
            target: "waiting",
            actions: assign({
              command: ({ event }) =>
                event.output.status === "success" ? (event.output.data as { command: CommandDto }).command : undefined,
            }),
          },
          { target: "cancelled" },
        ],
      },
    },
    waiting: {
      invoke: {
        src: "poll",
        input: ({ context }) => context.command!.id,
        onDone: [
          { guard: ({ event }) => event.output.status === "done", target: "done", actions: assign({ command: ({ event }) => event.output }) },
          { target: "failed", actions: assign({ command: ({ event }) => event.output }) },
        ],
        onError: "delayed",
      },
    },
    delayed: { on: { RETRY: "waiting", CLOSE: "closed" } },
    done: { type: "final" },
    failed: { type: "final" },
    cancelled: { type: "final" },
    closed: { type: "final" },
  },
});

export type CommandActor = ActorRefFrom<typeof commandMachine>;
export type CommandSnapshot = SnapshotFrom<typeof commandMachine>;
