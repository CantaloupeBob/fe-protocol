import type { PositionView } from "@/domain/position";
import type { FundsSnapshot } from "@/domain/funds";
import { deriveFundsStage } from "@/domain/funds";

export type JourneyStepId = "account" | "loan" | "bridge" | "agent" | "perp" | "trigger";
export type JourneyState = "done" | "current" | "todo";

export interface JourneyStep {
  id: JourneyStepId;
  title: string;
  hint: string;
  state: JourneyState;
}

/**
 * The happy path from "I have a wallet" to "a trigger is armed", derived purely from observed state so it is
 * correct after a reload and never claims progress the chain/Hyperliquid hasn't confirmed.
 */
export function deriveJourney(p: {
  position: PositionView;
  funds: FundsSnapshot;
  triggerCount: number;
}): JourneyStep[] {
  const { position, funds } = p;
  const hasLoan = position.colAmount.gt(0) || position.debt.gt(0);
  const bridged = funds.coreActive;
  const agentReady = funds.agent === "approved";
  const stage = deriveFundsStage(funds).stage;
  const inPerp = stage === "in_perp";
  const triggered = p.triggerCount > 0;

  const done = [true, hasLoan, bridged, agentReady, inPerp, triggered];
  const firstTodo = done.findIndex((d) => !d);

  const steps: Omit<JourneyStep, "state">[] = [
    { id: "account", title: "Create your Account", hint: "The contract that holds your collateral and your Hyperliquid balance." },
    { id: "loan", title: "Deposit collateral and borrow USDC", hint: "Send part of the loan to Hyperliquid as trading margin." },
    { id: "bridge", title: "Bridge funds to Hyperliquid", hint: "The first bridge activates your Hyperliquid account (1 USDC fee)." },
    { id: "agent", title: "Enable trading", hint: "Approve an agent so triggers can trade and funds can move spot to perp." },
    { id: "perp", title: "Funds in your perp balance", hint: "Moved from spot automatically once the agent is approved." },
    { id: "trigger", title: "Set a trigger", hint: "Open a position when your conditions are met." },
  ];

  return steps.map((s, i) => ({
    ...s,
    state: done[i] ? "done" : i === firstTodo ? "current" : "todo",
  }));
}
