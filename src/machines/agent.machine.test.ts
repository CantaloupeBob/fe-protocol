import { createActor, fromPromise, waitFor } from "xstate";
import { describe, expect, it, vi } from "vitest";
import type { AgentWithApproval } from "@/services/api/resources";
import { agentMachine, agentStage, type AgentObservation } from "./agent.machine";

const ACCOUNT = "0x00000000000000000000000000000000000000a1" as const;

const agent = (approved: boolean): AgentWithApproval => ({
  id: "id-1",
  userAddress: "0x00000000000000000000000000000000000000f1",
  accountAddress: ACCOUNT,
  agentAddress: "0x00000000000000000000000000000000000000b2",
  name: "ap-1234abcd",
  status: "active",
  createdAt: new Date().toISOString(),
  revokedAt: null,
  approved,
});

function setup(over: { createResult?: "success" | "cancelled"; txResult?: "success" | "cancelled"; poll?: () => Promise<unknown> } = {}) {
  const refetch = vi.fn();
  const machine = agentMachine.provide({
    actors: {
      createAgent: fromPromise(async () =>
        over.createResult === "cancelled" ? { status: "cancelled" } : { status: "success", data: { agent: agent(false) } },
      ) as never,
      approveTx: fromPromise(async () => ({ status: over.txResult ?? "success", hashes: [] })) as never,
      pollApproval: fromPromise(over.poll ?? (async () => agent(true))) as never,
    },
  });
  const actor = createActor(machine, { input: { account: ACCOUNT, refetch } }).start();
  const observe = (obs: AgentObservation) => actor.send({ type: "OBSERVE", obs });
  const stage = () => agentStage(actor.getSnapshot());
  return { actor, observe, stage, refetch };
}

describe("agentMachine", () => {
  it("starts in loading until both the Core and agent state are known", () => {
    const { stage, observe } = setup();
    expect(stage()).toBe("loading");
    observe({ coreActive: true, agent: undefined });
    expect(stage()).toBe("loading");
  });

  it("can't enable trading before the Core account exists (the first bridge activates it)", () => {
    const { stage, observe } = setup();
    observe({ coreActive: false, agent: null });
    expect(stage()).toBe("awaitingActivation");
    // even if an agent was created earlier, approving for an inactive Core account is pointless
    observe({ coreActive: false, agent: agent(false) });
    expect(stage()).toBe("awaitingActivation");
  });

  it("derives needsAgent / needsApproval / ready from what the server says", () => {
    const { stage, observe } = setup();
    observe({ coreActive: true, agent: null });
    expect(stage()).toBe("needsAgent");
    observe({ coreActive: true, agent: agent(false) });
    expect(stage()).toBe("needsApproval");
    observe({ coreActive: true, agent: agent(true) });
    expect(stage()).toBe("ready");
  });

  it("falls back to needsApproval when an approved agent expires or is revoked", () => {
    const { stage, observe } = setup();
    observe({ coreActive: true, agent: agent(true) });
    expect(stage()).toBe("ready");
    observe({ coreActive: true, agent: agent(false) });
    expect(stage()).toBe("needsApproval");
  });

  it("creates the agent and goes straight on to approve it, in one step", async () => {
    const { actor, observe, stage } = setup();
    observe({ coreActive: true, agent: null });
    actor.send({ type: "CREATE" });
    await waitFor(actor, () => stage() === "ready", { timeout: 2000 });
  });

  it("keeps the created agent for a retry when the approval is cancelled", async () => {
    const { actor, observe, stage } = setup({ txResult: "cancelled" });
    observe({ coreActive: true, agent: null });
    actor.send({ type: "CREATE" });
    await waitFor(actor, () => stage() === "needsApproval", { timeout: 2000 });

    // the API read hasn't caught up yet: must not flicker back to needsAgent
    observe({ coreActive: true, agent: null });
    expect(stage()).toBe("needsApproval");
  });

  it("returns to needsAgent if the user cancels the signature", async () => {
    const { actor, observe, stage } = setup({ createResult: "cancelled" });
    observe({ coreActive: true, agent: null });
    actor.send({ type: "CREATE" });
    await waitFor(actor, () => stage() === "needsAgent", { timeout: 2000 });
  });

  it("keeps the approval transaction's result when Hyperliquid is slow, and lets the user keep waiting", async () => {
    let attempts = 0;
    const { actor, observe, stage } = setup({
      poll: async () => {
        attempts += 1;
        if (attempts === 1) throw new Error("timeout");
        return agent(true);
      },
    });
    observe({ coreActive: true, agent: agent(false) });
    actor.send({ type: "APPROVE" });
    await waitFor(actor, () => stage() === "approvalDelayed", { timeout: 2000 });
    actor.send({ type: "RETRY" });
    await waitFor(actor, () => stage() === "ready", { timeout: 2000 });
  });

  it("leaves awaiting-approval as soon as an observation shows it approved", async () => {
    const { actor, observe, stage } = setup({ poll: () => new Promise(() => undefined) });
    observe({ coreActive: true, agent: agent(false) });
    actor.send({ type: "APPROVE" });
    await waitFor(actor, () => stage() === "awaitingHlApproval", { timeout: 2000 });
    observe({ coreActive: true, agent: agent(true) });
    expect(stage()).toBe("ready");
  });
});
