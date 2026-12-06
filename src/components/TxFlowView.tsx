import { useSelector } from "@xstate/react";
import { describeTxFlow, type TxFlowActor, type TxFlowOutput } from "@/machines/txFlow.machine";
import { Button, Notice } from "./ui";

/** Renders an in-flight txFlow actor: what it's doing now, and the right buttons when it needs the user. */
export function TxFlowView({
  actor,
  onClose,
}: {
  actor: TxFlowActor;
  onClose?: () => void;
}) {
  const snap = useSelector(actor, (s) => s);
  const { phase, step, progress } = describeTxFlow(snap);
  const output = snap.output as TxFlowOutput | undefined;

  if (snap.status === "done") {
    if (output?.status === "success") return null;
    return (
      <div className="flow">
        <Notice>Cancelled.</Notice>
        {onClose && <Button onClick={onClose}>Close</Button>}
      </div>
    );
  }

  // With an owner (`onClose`) a rejected prompt resets the form; nested flows keep offering a retry.
  const rejected = snap.matches("rejected");
  const err = snap.context.error;
  return (
    <div
      className="flow"
      aria-busy={!snap.matches("failed") && !snap.matches("rejected")}
    >
      <p className="flex items-center gap-2">
        {!snap.matches("failed") && <span className="spinner" />}
        <span>
          {snap.context.label && <strong>{snap.context.label}: </strong>}
          {phase}
          {step ? ` · ${step}` : ""}
          {progress ? ` (${progress})` : ""}
        </span>
      </p>
      {err && <Notice kind={rejected ? "warn" : "error"}>{err.message}</Notice>}
      {(snap.matches("failed") || rejected) && (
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
