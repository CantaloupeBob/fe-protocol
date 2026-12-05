import { useActorRef, useSelector } from "@xstate/react";
import { useEffect, useRef } from "react";
import type { Address } from "viem";
import { commandMachine, type CommandActor } from "@/machines/command.machine";
import type { SignedRequestActor } from "@/machines/signedRequest.machine";
import type { CommandRequest } from "@/services/api/resources";
import { SignedRequestView } from "./SignedRequestView";
import { Button, Notice } from "./ui";

/**
 * Runs one "do this now" command end to end: sign, queue, wait for the backend, show its answer.
 * Mount when the user confirms; `onClose` unmounts it so the next command starts from a fresh actor.
 */
export function CommandRunner({
  account,
  request,
  label,
  onSettled,
  onClose,
}: {
  account: Address;
  request: CommandRequest;
  label: string;
  /** Called once when the backend has answered (done or failed), e.g. to refetch balances. */
  onSettled?: () => void;
  onClose: () => void;
}) {
  const actor = useActorRef(commandMachine, { input: { account, request, label } });
  return <CommandView actor={actor} label={label} onSettled={onSettled} onClose={onClose} />;
}

function CommandView({
  actor,
  label,
  onSettled,
  onClose,
}: {
  actor: CommandActor;
  label: string;
  onSettled?: () => void;
  onClose: () => void;
}) {
  const snap = useSelector(actor, (s) => s);
  const command = snap.context.command;
  const submit = snap.children.submit as SignedRequestActor | undefined;

  const settled = useRef(false);
  useEffect(() => {
    if ((snap.matches("done") || snap.matches("failed")) && !settled.current) {
      settled.current = true;
      onSettled?.();
    }
  }, [snap, onSettled]);

  if (snap.matches("submitting") && submit) return <SignedRequestView actor={submit} label={label} />;

  if (snap.matches("waiting")) {
    return (
      <Notice>
        {label}: sent to your agent ({command?.status === "running" ? "executing" : "queued"}). Waiting for Hyperliquid's
        answer…
      </Notice>
    );
  }

  if (snap.matches("delayed")) {
    return (
      <div>
        <Notice kind="warn">
          {label}: the backend hasn't answered yet. It's still queued and may run; check Recent actions. (A command the
          backend can't run within 5 minutes is failed rather than executed late.)
        </Notice>
        <div className="flex gap-2">
          <Button onClick={() => actor.send({ type: "RETRY" })}>Keep waiting</Button>
          <Button
            onClick={() => {
              actor.send({ type: "CLOSE" });
              onClose();
            }}
          >
            Close
          </Button>
        </div>
      </div>
    );
  }

  const warnings = (command?.result?.warnings as string[] | undefined) ?? [];
  return (
    <div>
      {snap.matches("done") && (
        <>
          <Notice kind="ok">
            {label}: {command?.result?.summary ?? "done"}
          </Notice>
          {warnings.map((w) => (
            <Notice key={w} kind="warn">
              {w}
            </Notice>
          ))}
        </>
      )}
      {snap.matches("failed") && (
        <Notice kind="error">
          {label} failed: {command?.error ?? "unknown error"}
        </Notice>
      )}
      {snap.matches("cancelled") && <Notice>Cancelled.</Notice>}
      <Button onClick={onClose}>Close</Button>
    </div>
  );
}
