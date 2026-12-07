import { useEffect } from "react";
import type { Hex } from "viem";
import { create } from "zustand";
import {
  createActor,
  type Actor,
  type ActorOptions,
  type AnyActorLogic,
  type AnyActorRef,
  type AnyMachineSnapshot,
  type InputFrom,
} from "xstate";
import { commandMachine, type CommandActor } from "@/machines/command.machine";
import { fundsMoveMachine, type FundsMoveActor } from "@/machines/fundsMove.machine";
import { txFlowMachine, type TxFlowActor, type TxFlowOutput } from "@/machines/txFlow.machine";
import type { CommandRequest } from "@/services/api/resources";
import type { TxStep } from "@/services/chain/tx";

/**
 * Every user flow (transactions, signed requests, commands, fund moves) runs as an XState actor owned by this
 * store, not by a component. Switching tabs unmounts the UI but never stops a flow mid-flight: its toast keeps
 * updating, its side effects (refreshing data) still fire, and the UI re-attaches to the live actor on return.
 *
 * Two ways to get an actor:
 * - `startActor` (from an event handler): the flow exists until something calls `stopActor` (usually the view's
 *   Close button, or the store when it ends in a way that needs no acknowledgement).
 * - `usePersistentActor` (from a component that always has the machine, e.g. a form): created on first use, kept
 *   while a flow is in flight, and dropped once nothing is mounted and the machine is idle again.
 */
interface FlowStore {
  actors: Record<string, AnyActorRef>;
}

export const useFlowStore = create<FlowStore>(() => ({ actors: {} }));

const setActor = (key: string, actor: AnyActorRef | undefined) =>
  useFlowStore.setState((s) => {
    const actors = { ...s.actors };
    if (actor) actors[key] = actor;
    else delete actors[key];
    return { actors };
  });

export function stopActor(key: string) {
  const actor = useFlowStore.getState().actors[key];
  if (!actor) return;
  setActor(key, undefined);
  actor.stop();
}

export function startActor<L extends AnyActorLogic>(
  key: string,
  logic: L,
  input: InputFrom<L>,
  onSnapshot?: (snap: ReturnType<Actor<L>["getSnapshot"]>, actor: Actor<L>) => void,
): Actor<L> | undefined {
  if (useFlowStore.getState().actors[key]) return undefined;
  const actor = createActor(logic, { input } as ActorOptions<L>);
  if (onSnapshot) actor.subscribe((snap) => onSnapshot(snap, actor));
  setActor(key, actor);
  actor.start();
  return actor;
}

/** The live actor for `key`, if one is running. */
export function useActorByKey<A extends AnyActorRef>(key: string): A | undefined {
  return useFlowStore((s) => s.actors[key]) as A | undefined;
}

/* ---------- transaction flows ---------- */

export interface StartTx {
  label: string;
  plan: () => Promise<TxStep[]>;
  /** Runs when the flow succeeds, even if the form that started it is no longer mounted. */
  onSuccess?: (hashes: Hex[], toastId: string) => void;
  /** Keep the toast pending after confirmation; `onSuccess` is then responsible for settling it. */
  deferSuccess?: { message: string };
}

export function useTxFlow(key: string) {
  const flow = useActorByKey<TxFlowActor>(`tx:${key}`);
  return {
    flow,
    start: ({ label, plan, onSuccess, deferSuccess }: StartTx) =>
      startActor(
        `tx:${key}`,
        txFlowMachine,
        { label, plan, deferSuccess: !!deferSuccess, deferMessage: deferSuccess?.message },
        (snap) => {
        const output = snap.output as TxFlowOutput | undefined;
        if (snap.status === "done" && output?.status === "success") {
          stopActor(`tx:${key}`);
          onSuccess?.(output.hashes, snap.context.toastId);
        } else if (snap.matches("rejected")) {
          // A rejected wallet prompt isn't a failure: reset to the form.
          stopActor(`tx:${key}`);
        }
        },
      ),
    close: () => stopActor(`tx:${key}`),
  };
}

/* ---------- commands (sign, queue, wait for the backend) ---------- */

export interface StartCommand {
  account: `0x${string}`;
  request: CommandRequest;
  label: string;
  /** Called once when the backend has answered (done or failed), e.g. to refetch balances. */
  onSettled?: () => void;
}

export function useCommandFlow(key: string) {
  const flow = useActorByKey<CommandActor>(`cmd:${key}`);
  return {
    flow,
    start: ({ account, request, label, onSettled }: StartCommand) => {
      let settled = false;
      return startActor(`cmd:${key}`, commandMachine, { account, request, label }, (snap) => {
        if (!settled && (snap.matches("done") || snap.matches("failed"))) {
          settled = true;
          onSettled?.();
        }
      });
    },
    close: () => stopActor(`cmd:${key}`),
  };
}

/* ---------- fund moves ---------- */

export const moveKey = (account: string) => `move:${account}`;

export function useMoveFlow(account: string) {
  return useActorByKey<FundsMoveActor>(moveKey(account));
}

export function startMove(
  account: `0x${string}`,
  input: InputFrom<typeof fundsMoveMachine>,
  onLanded: () => void,
) {
  return startActor(moveKey(account), fundsMoveMachine, input, (snap) => {
    if (snap.matches("landed")) onLanded();
  });
}

/* ---------- persistent actors for always-present machines ---------- */

interface Entry {
  actor: AnyActorRef;
  refs: number;
  keepAlive: (snap: AnyMachineSnapshot) => boolean;
  started: boolean;
}

// Not reactive: nothing renders from membership, components just look their actor up.
const persistent = new Map<string, Entry>();

function release(key: string, entry: Entry) {
  if (persistent.get(key) !== entry) return;
  persistent.delete(key);
  entry.actor.stop();
}

const maybeRelease = (key: string, entry: Entry) => {
  if (entry.refs === 0 && !entry.keepAlive(entry.actor.getSnapshot() as AnyMachineSnapshot)) release(key, entry);
};

/**
 * Returns the actor for `key`, creating it on first use. While a flow is in flight (`keepAlive`) it survives the
 * component unmounting. Once unmounted and idle it's dropped, so the next visit starts fresh.
 * `onSnapshot` runs for every snapshot whether or not anything is mounted (use it for refetching).
 */
export function usePersistentActor<L extends AnyActorLogic>(
  key: string,
  logic: L,
  input: () => InputFrom<L>,
  opts: {
    keepAlive: (snap: ReturnType<Actor<L>["getSnapshot"]>) => boolean;
    onSnapshot?: (snap: ReturnType<Actor<L>["getSnapshot"]>) => void;
  },
): Actor<L> {
  let entry = persistent.get(key);
  if (!entry) {
    const actor = createActor(logic, { input: input() } as ActorOptions<L>);
    const created: Entry = {
      actor,
      refs: 0,
      keepAlive: opts.keepAlive as Entry["keepAlive"],
      started: false,
    };
    actor.subscribe((snap) => {
      opts.onSnapshot?.(snap);
      maybeRelease(key, created);
    });
    persistent.set(key, created);
    entry = created;
  }
  const current = entry;

  useEffect(() => {
    current.refs++;
    if (!current.started) {
      current.started = true;
      current.actor.start();
    }
    return () => {
      current.refs--;
      // Deferred so a StrictMode remount (or a quick re-render) doesn't drop an idle actor.
      setTimeout(() => maybeRelease(key, current), 0);
    };
  }, [key, current]);

  return current.actor as Actor<L>;
}
