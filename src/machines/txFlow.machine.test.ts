import { createActor, fromPromise, waitFor } from "xstate";
import { describe, expect, it, vi } from "vitest";
import type { TxStep } from "@/services/chain/tx";
import { txFlowMachine } from "./txFlow.machine";

const step = (id: string): TxStep => ({
  id,
  label: id,
  call: { address: "0x0000000000000000000000000000000000000001", abi: [], functionName: id },
});

const rejection = () => Object.assign(new Error("User rejected the request."), { code: 4001 });

function setup(over: {
  send?: (call: { functionName: string }) => Promise<`0x${string}`>;
  simulate?: (call: { functionName: string }) => Promise<void>;
  confirm?: (hash: `0x${string}`) => Promise<`0x${string}`>;
  plan: () => Promise<TxStep[]>;
}) {
  const send = vi.fn(over.send ?? (async (c) => `0x${c.functionName}` as `0x${string}`));
  const simulate = vi.fn(over.simulate ?? (async () => undefined));
  const confirm = vi.fn(over.confirm ?? (async (h) => h));
  const machine = txFlowMachine.provide({
    actors: {
      ensureChain: fromPromise(async () => null),
      simulate: fromPromise(async ({ input }) => {
        await simulate(input);
        return null;
      }),
      send: fromPromise(async ({ input }) => send(input)),
      confirm: fromPromise(async ({ input }) => confirm(input)),
    },
  });
  const actor = createActor(machine, { input: { label: "test", plan: over.plan } }).start();
  return { actor, send, simulate, confirm };
}

describe("txFlowMachine", () => {
  it("runs each planned step in order and reports the hashes", async () => {
    const { actor, send } = setup({ plan: async () => [step("approve"), step("deposit")] });
    const done = await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(done.output).toEqual({ status: "success", hashes: ["0xapprove", "0xdeposit"] });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("finishes immediately when nothing needs doing (e.g. nothing to approve)", async () => {
    const { actor, send } = setup({ plan: async () => [] });
    const done = await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(done.output?.status).toBe("success");
    expect(send).not.toHaveBeenCalled();
  });

  it("resets (cancels) when the wallet prompt is rejected", async () => {
    const { actor, send } = setup({
      plan: async () => [step("approve"), step("deposit")],
      send: async (c) => {
        if (c.functionName === "deposit") throw rejection();
        return `0x${c.functionName}` as `0x${string}`;
      },
    });
    const done = await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(done.output).toEqual({ status: "cancelled", hashes: ["0xapprove"] });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("resets when the confirmation wait fails", async () => {
    const { actor } = setup({
      plan: async () => [step("deposit")],
      confirm: async () => {
        throw new Error("rpc timeout");
      },
    });
    const done = await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(done.output?.status).toBe("cancelled");
  });

  it("surfaces a simulation failure before any wallet prompt, and can be cancelled", async () => {
    const { actor, send } = setup({
      plan: async () => [step("borrow")],
      simulate: async () => {
        throw new Error("would revert");
      },
    });
    const done = await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(done.output).toEqual({ status: "cancelled", hashes: [] });
    expect(send).not.toHaveBeenCalled();
  });

  it("fails cleanly if planning itself fails", async () => {
    const { actor } = setup({
      plan: async () => {
        throw new Error("rpc down");
      },
    });
    await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(actor.getSnapshot().context.error?.message).toBe("Something went wrong. Please try again.");
  });

  it("can be started later with START", async () => {
    const machine = txFlowMachine.provide({
      actors: {
        ensureChain: fromPromise(async () => null),
        simulate: fromPromise(async () => null),
        send: fromPromise(async () => "0x1" as `0x${string}`),
        confirm: fromPromise(async ({ input }) => input),
      },
    });
    const actor = createActor(machine, { input: {} }).start();
    expect(actor.getSnapshot().value).toBe("idle");
    actor.send({ type: "START", label: "x", plan: async () => [step("a")] });
    const done = await waitFor(actor, (s) => s.status === "done", { timeout: 2000 });
    expect(done.output?.status).toBe("success");
  });
});
