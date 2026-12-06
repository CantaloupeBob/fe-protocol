import { useSelector } from "@xstate/react";
import { useAccount } from "wagmi";
import { TxFlowView } from "@/components/TxFlowView";
import { Button, Card, Notice, shortAddress } from "@/components/ui";
import { createAccountMachine } from "@/machines/createAccount.machine";
import type { TxFlowActor } from "@/machines/txFlow.machine";
import { useOwnerAccounts, useProtocol } from "@/queries";
import { usePersistentActor } from "@/store/flows";
import { useSessionStore } from "@/store/session";
import { useQueryClient } from "@tanstack/react-query";
import { qk } from "@/queries/keys";

/** Step 1: create an Account. Drives createAccountMachine. */
export function CreateAccountPanel() {
  const { address } = useAccount();
  const protocol = useProtocol().data;
  if (!address || !protocol) return null;
  return <CreateAccountFlow key={address} owner={address} addrs={protocol} />;
}

function CreateAccountFlow({
  owner,
  addrs,
}: {
  owner: `0x${string}`;
  addrs: NonNullable<ReturnType<typeof useProtocol>["data"]>;
}) {
  const qc = useQueryClient();
  // Kept (even when idle-looking states are done) until the user continues, since the new Account isn't listed yet.
  const actor = usePersistentActor(`create-account:${owner}`, createAccountMachine, () => ({ owner, addrs }), {
    keepAlive: (snap) => !snap.matches("idle"),
  });
  const snap = useSelector(actor, (s) => s);
  const txActor = snap.children.createTx as TxFlowActor | undefined;

  return (
    <Card title="Create your Account">
      <p className="mb-6 text-sm text-ivory-dim">
        An Account is a contract only you control. It holds your collateral, owns your loan, and is your Hyperliquid
        trading account. You only need one.
      </p>

      {snap.matches("idle") && <Button className="btn-primary btn-block" onClick={() => actor.send({ type: "CREATE" })}>Create Account</Button>}
      {snap.matches("creating") && txActor && <TxFlowView actor={txActor} />}
      {snap.matches("resolving") && <Notice>Account created. Looking up its address…</Notice>}
      {snap.matches("resolveFailed") && (
        <div>
          <Notice kind="error">
            The transaction went through but we couldn't read the new address: {snap.context.error?.message}. Retrying
            does not create another Account.
          </Notice>
          <Button onClick={() => actor.send({ type: "RETRY" })}>Retry</Button>
        </div>
      )}
      {snap.matches("done") && snap.context.account && (
        <Notice kind="ok">
          Account {shortAddress(snap.context.account)} created.{" "}
          <Button
            onClick={() => {
              actor.send({ type: "RESET" });
              void qc.invalidateQueries({ queryKey: qk.ownerAccounts(owner) });
            }}
          >
            Continue
          </Button>
        </Notice>
      )}
    </Card>
  );
}

/** Pick between the wallet's Accounts. */
export function AccountPicker({ owner, selected }: { owner: `0x${string}`; selected: `0x${string}` }) {
  const { data: accounts } = useOwnerAccounts(owner);
  const select = useSessionStore((s) => s.selectAccount);
  const list = accounts ?? [selected];

  return (
    <label className="flex items-center gap-3 text-sm">
      <span className="stat-label">Account</span>
      {list.length > 1 ? (
        <select value={selected} onChange={(e) => select(owner, e.target.value as `0x${string}`)}>
          {list.map((a) => (
            <option key={a} value={a}>
              {shortAddress(a)}
            </option>
          ))}
        </select>
      ) : (
        <span className="font-mono text-ivory-dim border border-line px-2 py-1" title={selected}>
          {shortAddress(selected)}
        </span>
      )}
    </label>
  );
}
