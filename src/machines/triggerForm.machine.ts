import type { Address } from "viem";
import { assign, setup, type ActorRefFrom, type SnapshotFrom } from "xstate";
import { SIGNED_ACTIONS } from "@/config/constants";
import {
  emptyTriggerDraft,
  toCreateTriggerBody,
  validateTriggerDraft,
  type TriggerContext,
  type TriggerDraft,
  type TriggerField,
} from "@/domain/trigger";
import type { TriggerDto } from "@/services/api/resources";
import { signedRequestMachine } from "./signedRequest.machine";

/**
 * Creating a trigger:
 *
 *   editing --SUBMIT--> validating --ok--> submitting (signed POST /v1/triggers) --> created
 *      ^                    |  errors                      |  cancelled
 *      +--------------------+------------------------------+
 *
 * Client-side validation mirrors api-protocol and be-protocol so doomed triggers never leave the browser (min
 * notional, leverage caps, a price level that's already crossed). Server-side rejections (409 no approved agent,
 * 400 price already reached, ...) are surfaced by the child signed-request flow, which keeps the draft intact.
 */

export interface TriggerFormInput {
  account: Address;
  asset?: string;
  /** Live market/balance data for validation; called at SUBMIT time so it's never stale. */
  getContext: () => TriggerContext;
}

export interface TriggerFormContext {
  account: Address;
  draft: TriggerDraft;
  errors: Partial<Record<TriggerField, string>>;
  warnings: string[];
  created?: TriggerDto;
  getContext: () => TriggerContext;
}

export type TriggerFormEvent =
  | { type: "EDIT"; patch: Partial<TriggerDraft> }
  | { type: "SUBMIT" }
  | { type: "RESET" };

export const triggerFormMachine = setup({
  types: {
    context: {} as TriggerFormContext,
    events: {} as TriggerFormEvent,
    input: {} as TriggerFormInput,
  },
  actors: { createTrigger: signedRequestMachine },
  actions: {
    applyEdit: assign(({ context, event }) => {
      if (event.type !== "EDIT") return {};
      const errors = { ...context.errors };
      for (const key of Object.keys(event.patch) as TriggerField[]) delete errors[key];
      return { draft: { ...context.draft, ...event.patch }, errors };
    }),
    validate: assign(({ context }) => {
      const v = validateTriggerDraft(context.draft, context.getContext());
      return { errors: v.errors, warnings: v.warnings };
    }),
    reset: assign(({ context }) => ({
      draft: emptyTriggerDraft(context.draft.asset),
      errors: {},
      warnings: [],
      created: undefined,
    })),
  },
  guards: {
    isValid: ({ context }) => Object.keys(context.errors).length === 0,
  },
}).createMachine({
  id: "triggerForm",
  context: ({ input }) => ({
    account: input.account,
    draft: emptyTriggerDraft(input.asset),
    errors: {},
    warnings: [],
    getContext: input.getContext,
  }),
  initial: "editing",
  states: {
    editing: {
      on: {
        EDIT: { actions: "applyEdit" },
        SUBMIT: "validating",
      },
    },
    validating: {
      entry: "validate",
      always: [{ guard: "isValid", target: "submitting" }, { target: "editing" }],
    },
    submitting: {
      invoke: {
        id: "createTrigger",
        src: "createTrigger",
        input: ({ context }) => ({
          label: "Create trigger",
          spec: {
            method: "POST" as const,
            path: "/v1/triggers",
            action: SIGNED_ACTIONS.triggerCreate,
            body: toCreateTriggerBody(context.draft, context.account),
          },
        }),
        onDone: [
          {
            guard: ({ event }) => event.output.status === "success",
            target: "created",
            actions: assign({
              created: ({ event }) =>
                event.output.status === "success"
                  ? (event.output.data as { trigger: TriggerDto }).trigger
                  : undefined,
            }),
          },
          { target: "editing" },
        ],
      },
    },
    created: {
      on: { RESET: { target: "editing", actions: "reset" } },
    },
  },
});

export type TriggerFormActor = ActorRefFrom<typeof triggerFormMachine>;
export type TriggerFormSnapshot = SnapshotFrom<typeof triggerFormMachine>;
