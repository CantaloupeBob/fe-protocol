import { useSelector } from "@xstate/react";
import type { CommandActor } from "@/machines/command.machine";
import type { SignedRequestActor } from "@/machines/signedRequest.machine";
import { SignedRequestView } from "./SignedRequestView";
import { Button, Notice } from "./ui";

/**
 * Shows a command that lives in the flow store (see `useCommandFlow`): sign, queue, wait for the backend, show its
 * answer. `onClose` should stop the flow so the next command starts from a fresh actor.
 */
export function CommandView({ actor, onClose }: { actor: CommandActor; onClose: () => void }) {
  const snap = useSelector(actor, (s) => s);
  const command = snap.context.command;
  const submit = snap.children.submit as SignedRequestActor | undefined;

  const label = snap.context.label ?? "Command";

  if (snap.matches("submitting") && submit) return <SignedRequestView actor={submit} label={label} />;

  if (snap.matches("waiting")) {
    return (
      <div className="flow">
      <Notice>
        {label}: sent to your agent ({command?.status === "running" ? "executing" : "queued"}). Waiting for Hyperliquid's
        answer…
      </Notice>
      </div>
    );
  }

  if (snap.matches("delayed")) {
    return (
      <div className="flow">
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
    <div className="flow">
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
