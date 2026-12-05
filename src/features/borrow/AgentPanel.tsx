import { useActorRef, useSelector } from "@xstate/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import type { Address } from "viem";
import { SignedRequestView } from "@/components/SignedRequestView";
import { TxFlowView } from "@/components/TxFlowView";
import { Button, Card, Notice, Stat, shortAddress } from "@/components/ui";
import { AGENT_VALID_DAYS } from "@/config/constants";
import { agentMachine, agentStage, effectiveAgent } from "@/machines/agent.machine";
import type { SignedRequestActor } from "@/machines/signedRequest.machine";
import type { TxFlowActor } from "@/machines/txFlow.machine";
import { useAgent } from "@/queries";
import { qk } from "@/queries/keys";

/**
 * Enable trading: get an agent from the API, have the Account approve it on Hyperliquid, wait for Hyperliquid to
 * confirm. Once approved the backend can also move bridged margin from spot to perp.
 */
export function AgentPanel({ account, coreActive }: { account: Address; coreActive: boolean }) {
  const qc = useQueryClient();
  const actor = useActorRef(agentMachine, {
    input: { account, refetch: () => void qc.invalidateQueries({ queryKey: qk.agent(account) }) },
  });
  const agentQuery = useAgent(account);

  // Feed server truth into the machine. It decides what state that means.
  useEffect(() => {
    actor.send({
      type: "OBSERVE",
      obs: { coreActive, agent: agentQuery.isSuccess ? agentQuery.data : undefined },
    });
  }, [actor, coreActive, agentQuery.isSuccess, agentQuery.data]);

  const snap = useSelector(actor, (s) => s);
  const stage = agentStage(snap);
  const agent = effectiveAgent(snap.context);
  const createChild = snap.children.createAgent as SignedRequestActor | undefined;
  const approveChild = snap.children.approveTx as TxFlowActor | undefined;

  return (
    <Card title="Trading agent">
      <p className="mb-2 text-sm">
        An agent is a key held by our backend that may place trades for your Account on Hyperliquid, and nothing else
        (it can't withdraw). You approve it once from your Account; approvals last {AGENT_VALID_DAYS} days.
      </p>

      {agentQuery.error && <Notice kind="error">Couldn't load agent status: {agentQuery.error.message}</Notice>}

      {stage === "loading" && <Notice>Loading…</Notice>}

      {stage === "awaitingActivation" && (
        <Notice kind="info">
          Your Hyperliquid account doesn't exist yet. Bridge funds to it first (borrow with a margin amount or use the
          Funds panel). The first bridge activates it for a 1 USDC fee; then you can enable trading here.
        </Notice>
      )}

      {stage === "needsAgent" && (
        <div>
          <Notice kind="ok">Your Hyperliquid account is active. Enable trading to continue: you sign a request, then approve the new agent from your wallet.</Notice>
          <Button className="btn-primary" onClick={() => actor.send({ type: "CREATE" })}>Enable trading</Button>
        </div>
      )}

      {stage === "creatingAgent" && createChild && <SignedRequestView actor={createChild} label="Create agent" />}

      {stage === "needsApproval" && agent && (
        <div>
          <Stat label="Agent" value={shortAddress(agent.agentAddress)} hint={agent.name} />
          <Notice kind="warn">
            {agent.approved === false && agentQuery.data
              ? "This agent isn't approved on Hyperliquid (never approved, or its approval expired). Approve it from your Account."
              : "Approve this agent from your Account (a transaction from your wallet)."}
          </Notice>
          <Button className="btn-primary" onClick={() => actor.send({ type: "APPROVE" })}>Approve agent</Button>
        </div>
      )}

      {stage === "approving" && approveChild && <TxFlowView actor={approveChild} />}

      {stage === "awaitingHlApproval" && (
        <Notice>Approval submitted. Waiting for Hyperliquid to apply it (usually a few seconds)…</Notice>
      )}

      {stage === "approvalDelayed" && (
        <div>
          <Notice kind="warn">
            Hyperliquid hasn't confirmed the approval yet. The transaction succeeded, so this is usually just a delay.
          </Notice>
          <div className="flex gap-2">
            <Button onClick={() => actor.send({ type: "RETRY" })}>Keep waiting</Button>
            <Button onClick={() => actor.send({ type: "APPROVE" })}>Send the approval again</Button>
          </div>
        </div>
      )}

      {stage === "ready" && agent && (
        <div>
          <Notice kind="ok">Trading is enabled.</Notice>
          <Stat label="Agent" value={shortAddress(agent.agentAddress)} hint={agent.name} />
        </div>
      )}
    </Card>
  );
}
