import { useSelector } from "@xstate/react";
import { queryClient } from "@/lib/queryClient";
import { usePersistentActor } from "@/store/flows";
import { useEffect, type ReactNode } from "react";
import type { Address } from "viem";
import { SignedRequestView } from "@/components/SignedRequestView";
import { TxFlowView } from "@/components/TxFlowView";
import { Button, Card, Disclosure, Notice, Row, shortAddress } from "@/components/ui";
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
function BareShell({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section>
      {title && <h3 className="eyebrow">{title}</h3>}
      {children}
    </section>
  );
}

export function AgentPanel({
  account,
  coreActive,
  bare = false,
}: {
  account: Address;
  coreActive: boolean;
  /** Render without its own card, for embedding inside another panel. */
  bare?: boolean;
}) {
  const actor = usePersistentActor(
    `agent:${account}`,
    agentMachine,
    () => ({ account, refetch: () => void queryClient.invalidateQueries({ queryKey: qk.agent(account) }) }),
    // Observing states are derived from server data and rebuilt on the next visit; the rest are in-flight work.
    { keepAlive: (snap) => ["creatingAgent", "approving", "awaitingHlApproval", "approvalDelayed"].includes(snap.value as string) },
  );
  const agentQuery = useAgent(account);

  // Feed server truth into the machine. It decides what state that means.
  useEffect(() => {
    actor.send({
      type: "OBSERVE",
      obs: { coreActive, agent: agentQuery.isSuccess ? agentQuery.data : undefined },
    });
  }, [actor, coreActive, agentQuery.isSuccess, agentQuery.data]);

  const Shell = bare ? BareShell : Card;
  const snap = useSelector(actor, (s) => s);
  const stage = agentStage(snap);
  const agent = effectiveAgent(snap.context);
  const createChild = snap.children.createAgent as SignedRequestActor | undefined;
  const approveChild = snap.children.approveTx as TxFlowActor | undefined;

  if (stage === "ready" && agent) {
    return (
      <div
        className={`flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm ${bare ? "py-3 border-y border-line" : "panel panel-tight"}`}
      >
        <span>
          <span className="dot mr-2.5" />
          Trading is enabled.
        </span>
        <span className="font-mono text-xs text-fog" title={`${agent.name} · ${agent.agentAddress}`}>
          agent {shortAddress(agent.agentAddress)}
        </span>
      </div>
    );
  }

  return (
    <Shell title="Enable trading">
      {agentQuery.error && <Notice kind="error">Couldn't load agent status: {agentQuery.error.message}</Notice>}

      {stage === "loading" && <Notice>Checking agent status…</Notice>}

      {stage === "awaitingActivation" && (
        <Notice kind="info">
          Your Hyperliquid account doesn't exist yet. Bridge funds to it first by borrowing with a margin amount, or
          transfer under Funds. The first bridge activates it for a 1 USDC fee.
        </Notice>
      )}

      {stage === "needsAgent" && (
        <div>
          <Notice kind="ok">Your Hyperliquid account is active. Sign a request, then approve the new agent from your wallet.</Notice>
          <Button className="btn-primary btn-block mt-4" onClick={() => actor.send({ type: "CREATE" })}>Enable trading</Button>
        </div>
      )}

      {stage === "creatingAgent" && createChild && <SignedRequestView actor={createChild} label="Create agent" />}

      {stage === "needsApproval" && agent && (
        <div>
          <Row label="Agent" value={<span className="font-mono">{shortAddress(agent.agentAddress)}</span>} />
          <Notice kind="warn">
            {agent.approved === false && agentQuery.data
              ? "This agent isn't approved on Hyperliquid (never approved, or its approval expired). Approve it from your Account."
              : "Approve this agent from your Account (a transaction from your wallet)."}
          </Notice>
          <Button className="btn-primary btn-block mt-4" onClick={() => actor.send({ type: "APPROVE" })}>Approve agent</Button>
        </div>
      )}

      {stage === "approving" && approveChild && <TxFlowView actor={approveChild} />}

      {stage === "awaitingHlApproval" && (
        <div className="flow">
          <Notice>Approval submitted. Waiting for Hyperliquid to apply it (usually a few seconds)…</Notice>
        </div>
      )}

      {stage === "approvalDelayed" && (
        <div className="flow">
          <Notice kind="warn">
            Hyperliquid hasn't confirmed the approval yet. The transaction succeeded, so this is usually just a delay.
          </Notice>
          <div className="flex gap-2">
            <Button onClick={() => actor.send({ type: "RETRY" })}>Keep waiting</Button>
            <Button onClick={() => actor.send({ type: "APPROVE" })}>Send the approval again</Button>
          </div>
        </div>
      )}

      <div className="mt-4">
        <Disclosure title="How agents work">
          <p className="text-xs text-fog">
            An agent is a key held by our backend that may place trades for your Account on Hyperliquid, and nothing
            else (it can't withdraw). You approve it once from your Account; approvals last {AGENT_VALID_DAYS} days.
          </p>
        </Disclosure>
      </div>
    </Shell>
  );
}
