// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { createMachine } from "xstate";
import { startActor, stopActor, useFlowStore, usePersistentActor } from "./flows";

const machine = createMachine({
  initial: "idle",
  states: { idle: { on: { GO: "busy" } }, busy: { on: { DONE: "idle" } } },
});

const opts = { keepAlive: (s: { matches: (v: string) => boolean }) => s.matches("busy") };

describe("flow store", () => {
  it("keeps a started flow alive until it is stopped", () => {
    const actor = startActor("t1", machine, undefined);
    expect(useFlowStore.getState().actors.t1).toBe(actor);
    expect(startActor("t1", machine, undefined)).toBeUndefined();
    stopActor("t1");
    expect(useFlowStore.getState().actors.t1).toBeUndefined();
  });

  it("keeps a busy persistent actor across unmount and drops it once idle", () => {
    vi.useFakeTimers();
    const first = renderHook(() => usePersistentActor("p1", machine, () => undefined, opts));
    const actor = first.result.current;
    act(() => actor.send({ type: "GO" }));
    first.unmount();
    vi.runAllTimers();

    const second = renderHook(() => usePersistentActor("p1", machine, () => undefined, opts));
    expect(second.result.current).toBe(actor);
    expect(actor.getSnapshot().matches("busy")).toBe(true);

    second.unmount();
    act(() => actor.send({ type: "DONE" }));
    vi.runAllTimers();
    const third = renderHook(() => usePersistentActor("p1", machine, () => undefined, opts));
    expect(third.result.current).not.toBe(actor);
    third.unmount();
    vi.useRealTimers();
  });
});
