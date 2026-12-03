import type { Address } from "viem";
import { POLL, SIGNED_ACTIONS } from "@/config/constants";
import { getCommand, type CommandDto, type CommandRequest } from "@/services/api/resources";
import type { SignedRequestSpec } from "@/services/api/signing";

/** The signed request that queues `request` for the Account's agent. */
export function commandSpec(account: Address, request: CommandRequest): SignedRequestSpec {
  return {
    method: "POST",
    path: "/v1/commands",
    action: SIGNED_ACTIONS.commandCreate,
    body: { ...request, accountAddress: account },
  };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("aborted", "AbortError"));
    });
  });

/**
 * The API only queues a command; the backend executes it with the agent and writes the outcome back. Poll until it
 * is `done` or `failed`. Throws on timeout (the command may still run: the caller treats that as "still waiting").
 */
export async function waitForCommand(
  id: string,
  signal: AbortSignal,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<CommandDto> {
  const deadline = Date.now() + (opts.timeoutMs ?? POLL.commandTimeout);
  while (Date.now() < deadline) {
    const command = await getCommand(id, signal).catch((e) => {
      if (e instanceof DOMException) throw e;
      return null; // transient: keep polling
    });
    if (command && (command.status === "done" || command.status === "failed")) return command;
    await sleep(opts.intervalMs ?? POLL.command, signal);
  }
  throw new Error("The backend hasn't finished this yet");
}
