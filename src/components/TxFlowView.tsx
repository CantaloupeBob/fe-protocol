import { useActorRef, useSelector } from "@xstate/react";
import { useEffect, useRef } from "react";
import type { Hex } from "viem";
import {
  describeTxFlow,
  txFlowMachine,
  type TxFlowActor,
  type TxFlowOutput,
} from "@/machines/txFlow.machine";
import type { TxStep } from "@/services/chain/tx";
import { Button, Notice } from "./ui";

/** Renders an in-flight txFlow actor: what it's doing now, and the right buttons when it needs the user. */
export function TxFlowView({
  actor,
  onSuccess,
  onClose,
}: {
  actor: TxFlowActor;
  onSuccess?: (hashes: Hex[]) => void;
  onClose?: () => void;
}) {
  const snap = useSelector(actor, (s) => s);
  const { phase, step, progress } = describeTxFlow(snap);
  const output = snap.output as TxFlowOutput | undefined;

  const fired = useRef(false);
  useEffect(() => {
    if (snap.status === "done" && output?.status === "success" && !fired.current) {
      fired.current = true;
      onSuccess?.(output.hashes);
    }
  }, [snap.status, output, onSuccess]);

  if (snap.status === "done") {
    return output?.status === "success" ? (
      <div>
        <Notice kind="ok">{snap.context.label || "Transaction"} complete.</Notice>
        {onClose && <Button onClick={onClose}>Close</Button>}
      </div>
    ) : (
      <div>
        <Notice>Cancelled.</Notice>
        {onClose && <Button onClick={onClose}>Close</Button>}
      </div>
    );
  }

  const err = snap.context.error;
  return (
    <div>
      <p>
        {snap.context.label && <strong>{snap.context.label}: </strong>}
        {phase}
        {step ? ` · ${step}` : ""}
        {progress ? ` (${progress})` : ""}
      </p>
      {err && <Notice kind={err.kind === "user_rejected" ? "warn" : "error"}>{err.message}</Notice>}
      {(snap.matches("failed") || snap.matches("rejected")) && (
        <div className="flex gap-2">
          <Button onClick={() => actor.send({ type: "RETRY" })}>
            {snap.context.resume === "confirm" ? "Keep waiting" : "Try again"}
          </Button>
          <Button onClick={() => actor.send({ type: "CANCEL" })}>Cancel</Button>
        </div>
      )}
    </div>
  );
}

/**
 * Runs one planned transaction flow in its own actor. Mount it when the user submits; unmount (via `onClose`)
 * when they're done, which discards the actor so the next submit starts clean.
 */
export function TxFlowRunner({
  label,
  plan,
  onSuccess,
  onClose,
}: {
  label: string;
  plan: () => Promise<TxStep[]>;
  onSuccess?: (hashes: Hex[]) => void;
  onClose: () => void;
}) {
  const actor = useActorRef(txFlowMachine, { input: { label, plan } });
  return <TxFlowView actor={actor} onSuccess={onSuccess} onClose={onClose} />;
}
