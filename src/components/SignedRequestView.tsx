import { useSelector } from "@xstate/react";
import {
  describeSignedRequest,
  type SignedRequestActor,
} from "@/machines/signedRequest.machine";
import { Button, Notice } from "./ui";

/** Renders an in-flight signed API request, with API-aware wording for the errors users can actually act on. */
export function SignedRequestView({ actor, label }: { actor: SignedRequestActor; label: string }) {
  const snap = useSelector(actor, (s) => s);
  const err = snap.context.error;

  return (
    <div className="flow">
      <p>
        <strong>{label}: </strong>
        {describeSignedRequest(snap)}
      </p>
      {err && (
        <Notice kind={err.kind === "user_rejected" ? "warn" : "error"}>
          {friendlyApiError(err.status, err.code, err.message)}
        </Notice>
      )}
      {(snap.matches("failed") || snap.matches("rejected")) && (
        <div className="flex gap-2">
          <Button onClick={() => actor.send({ type: "RETRY" })}>Try again</Button>
          <Button onClick={() => actor.send({ type: "CANCEL" })}>Cancel</Button>
        </div>
      )}
    </div>
  );
}

export function friendlyApiError(status: number | undefined, code: string | undefined, message: string): string {
  if (status === 404 && /route not found/i.test(message)) {
    return "The API doesn't have this endpoint yet (see docs/API_GAPS.md).";
  }
  if (code === "network_error") return message;
  if (status === 401) return `Authentication failed: ${message}`;
  if (status === 409 && /not approved|no active agent/i.test(message)) {
    return `${message} Enable trading in the Agent panel first.`;
  }
  return message;
}
