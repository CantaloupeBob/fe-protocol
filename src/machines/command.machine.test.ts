import { createActor, fromPromise, waitFor } from "xstate";
import { describe, expect, it } from "vitest";
import type { CommandDto } from "@/services/api/resources";
import { commandMachine } from "./command.machine";

const ACCOUNT = "0x00000000000000000000000000000000000000a1" as const;
const request = { type: "cancel_orders", asset: null } as const;

const cmd = (over: Partial<CommandDto> = {}): CommandDto => ({
  id: "c1", userAddress: ACCOUNT, accountAddress: ACCOUNT, agentId: "a", type: "cancel_orders", params: {},
  status: "pending", result: null, error: null, createdAt: "", startedAt: null, finishedAt: null, ...over,
});

function run(opts: { submit: unknown; poll: () => Promise<CommandDto> }) {
  const machine = commandMachine.provide({
    actors: { submit: fromPromise(async () => opts.submit) as never, poll: fromPromise(opts.poll) as never },
  });
  const actor = createActor(machine, { input: { account: ACCOUNT, request } }).start();
  return actor;
}

const queued = { status: "success", data: { command: cmd() } };

describe("commandMachine", () => {
  it("queues, waits for the backend, and finishes done with its result", async () => {
    const actor = run({ submit: queued, poll: async () => cmd({ status: "done", result: { summary: "Cancelled 2 orders" } }) });
    const s = await waitFor(actor, (x) => x.status === "done", { timeout: 2000 });
    expect(s.value).toBe("done");
    expect(s.context.command?.result?.summary).toBe("Cancelled 2 orders");
  });

  it("surfaces the backend's own sentence when the command fails", async () => {
    const actor = run({ submit: queued, poll: async () => cmd({ status: "failed", error: "Insufficient free margin: about 204.00 USDC needed, 100.00 available" }) });
    const s = await waitFor(actor, (x) => x.status === "done", { timeout: 2000 });
    expect(s.value).toBe("failed");
    expect(s.context.command?.error).toMatch(/Insufficient free margin/);
  });

  it("ends cancelled, without polling, if the user declines to sign", async () => {
    let polled = false;
    const actor = run({ submit: { status: "cancelled" }, poll: async () => { polled = true; return cmd(); } });
    const s = await waitFor(actor, (x) => x.status === "done", { timeout: 2000 });
    expect(s.value).toBe("cancelled");
    expect(polled).toBe(false);
  });

  it("treats a slow backend as delayed (still queued), not failed, and lets the user keep waiting", async () => {
    let n = 0;
    const actor = run({
      submit: queued,
      poll: async () => {
        if (++n === 1) throw new Error("timeout");
        return cmd({ status: "done", result: { summary: "ok" } });
      },
    });
    await waitFor(actor, (x) => x.matches("delayed"), { timeout: 2000 });
    actor.send({ type: "RETRY" });
    const s = await waitFor(actor, (x) => x.status === "done", { timeout: 2000 });
    expect(s.value).toBe("done");
  });
});
