import { useEffect } from "react";
import { useSelector } from "@xstate/react";
import { describeTxFlow, type TxFlowActor, type TxFlowOutput } from "@/machines/txFlow.machine";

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

  const ended = snap.status === "done";
  // A rejected or failed flow just resets: the owner drops it (failures are announced by a toast).
  useEffect(() => {
    if (ended && output?.status !== "success") onClose?.();
  }, [ended, output?.status, onClose]);

  if (ended) return null;

  return (
    <div className="flow" aria-busy>
      <p className="flex items-center gap-2">
        <span className="spinner" />
        <span>
          {snap.context.label && <strong>{snap.context.label}: </strong>}
          {phase}
          {step ? ` · ${step}` : ""}
          {progress ? ` (${progress})` : ""}
        </span>
      </p>
    </div>
  );
}
