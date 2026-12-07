import { assign, fromPromise, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { isUserRejection, toFlowError, type FlowError } from "@/lib/errors";
import { newToastId, toast } from "@/store/toast";
import {
  fetchNonce,
  sendSigned,
  signRequest,
  type SignedHeaders,
  type SignedRequestSpec,
} from "@/services/api/signing";
import { connectedAddress } from "@/services/chain/tx";

/**
 * An interactive "make this EIP-712 signed API call" workflow. api-protocol's auth is single-use-nonce based:
 *
 *   fetchingNonce -> awaitingSignature (wallet prompt, may switch network) -> sending -> success
 *
 * Any failure restarts from a fresh nonce on RETRY (a nonce is burned the moment the server verifies the
 * signature, so a request whose response was lost can't be replayed with the old one).
 */

export interface SignedRequestInput {
  spec: SignedRequestSpec;
  /** Toast title, e.g. "Create trigger". */
  label?: string;
  /** Continue a toast owned by a parent flow, which then also announces the final success. */
  toastId?: string;
  /** Parent flows that have more to do after the request succeeds announce success themselves. */
  announceSuccess?: boolean;
}

export type SignedRequestOutput =
  | { status: "success"; data: unknown }
  | { status: "cancelled" };

export interface SignedRequestContext {
  spec: SignedRequestSpec;
  label: string;
  toastId: string;
  announceSuccess: boolean;
  nonce?: string;
  headers?: SignedHeaders;
  error?: FlowError;
  outcome?: SignedRequestOutput;
}

export type SignedRequestEvent = { type: "RETRY" } | { type: "CANCEL" };

export const signedRequestMachine = setup({
  types: {
    context: {} as SignedRequestContext,
    events: {} as SignedRequestEvent,
    input: {} as SignedRequestInput,
    output: {} as SignedRequestOutput,
  },
  actors: {
    fetchNonce: fromPromise(async () => fetchNonce(connectedAddress())),
    sign: fromPromise(
      async ({ input }: { input: { spec: SignedRequestSpec; nonce: string } }) =>
        signRequest({
          action: input.spec.action,
          resource: input.spec.resource,
          body: input.spec.body,
          nonce: input.nonce,
        }),
    ),
    send: fromPromise(
      async ({ input }: { input: { spec: SignedRequestSpec; headers: SignedHeaders } }) =>
        sendSigned<unknown>(input.spec, input.headers),
    ),
  },
  actions: {
    recordError: assign({
      error: ({ event }) => toFlowError((event as unknown as { error: unknown }).error),
    }),
    clearError: assign({ error: () => undefined }),
    toastPending: ({ context }, params: { message: string }) =>
      toast.pending(context.toastId, { title: context.label, message: params.message }),
    toastFailure: ({ context }) =>
      toast.error(context.toastId, { title: `${context.label} failed`, message: context.error?.message }),
    toastSuccess: ({ context }) => {
      if (context.announceSuccess) toast.success(context.toastId, { title: `${context.label} succeeded` });
    },
    toastDismiss: ({ context }) => toast.dismiss(context.toastId),
  },
  guards: {
    userRejected: ({ event }) => isUserRejection((event as unknown as { error: unknown }).error),
  },
}).createMachine({
  id: "signedRequest",
  context: ({ input }) => ({
    spec: input.spec,
    label: input.label ?? "Request",
    toastId: input.toastId ?? newToastId(),
    announceSuccess: input.announceSuccess ?? true,
  }),
  initial: "fetchingNonce",
  output: ({ context }) => context.outcome!,
  states: {
    fetchingNonce: {
      entry: ["clearError", { type: "toastPending", params: { message: "Preparing…" } }],
      invoke: {
        src: "fetchNonce",
        onDone: { target: "awaitingSignature", actions: assign({ nonce: ({ event }) => event.output }) },
        onError: { target: "failed", actions: "recordError" },
      },
    },
    awaitingSignature: {
      entry: { type: "toastPending", params: { message: "Sign the request in your wallet (no gas)" } },
      invoke: {
        src: "sign",
        input: ({ context }) => ({ spec: context.spec, nonce: context.nonce! }),
        onDone: { target: "sending", actions: assign({ headers: ({ event }) => event.output }) },
        onError: [
          { guard: "userRejected", target: "rejected", actions: "recordError" },
          { target: "failed", actions: "recordError" },
        ],
      },
    },
    sending: {
      entry: { type: "toastPending", params: { message: "Sending…" } },
      invoke: {
        src: "send",
        input: ({ context }) => ({ spec: context.spec, headers: context.headers! }),
        onDone: {
          target: "success",
          actions: assign({ outcome: ({ event }) => ({ status: "success", data: event.output }) as SignedRequestOutput }),
        },
        onError: { target: "failed", actions: "recordError" },
      },
    },
    rejected: { always: "cancelled" },
    failed: { entry: "toastFailure", always: "aborted" },
    aborted: { type: "final", entry: assign({ outcome: () => ({ status: "cancelled" }) as SignedRequestOutput }) },
    success: { type: "final", entry: "toastSuccess" },
    cancelled: {
      type: "final",
      entry: [assign({ outcome: () => ({ status: "cancelled" }) as SignedRequestOutput }), "toastDismiss"],
    },
  },
});

export type SignedRequestActor = ActorRefFrom<typeof signedRequestMachine>;
export type SignedRequestSnapshot = SnapshotFrom<typeof signedRequestMachine>;

export function describeSignedRequest(s: SignedRequestSnapshot): string {
  switch (s.value) {
    case "fetchingNonce":
      return "Requesting a nonce";
    case "awaitingSignature":
      return "Sign the request in your wallet (no gas, no transaction)";
    case "sending":
      return "Sending";
    case "rejected":
      return "Rejected in wallet";
    case "failed":
      return "Failed";
    case "success":
      return "Done";
    default:
      return "";
  }
}
