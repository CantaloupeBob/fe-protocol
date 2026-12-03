import { useActorRef, useSelector } from "@xstate/react";
import { useState } from "react";
import { useAccount } from "wagmi";
import { TxFlowView } from "@/components/TxFlowView";
import { Button, Card, Notice, shortAddress } from "@/components/ui";
import { createAccountMachine } from "@/machines/createAccount.machine";
import type { TxFlowActor } from "@/machines/txFlow.machine";
import { useOwnerAccounts, useProtocol } from "@/queries";
import { readAccountOwner } from "@/services/chain/accounts";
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
  const actor = useActorRef(createAccountMachine, { input: { owner, addrs } });
  const snap = useSelector(actor, (s) => s);
  const txActor = snap.children.createTx as TxFlowActor | undefined;

  return (
    <Card title="Create your Account">
      <p className="mb-2">
        An Account is a contract only you control. It holds your collateral, owns your loan, and is your Hyperliquid
        trading account.
      </p>

      {snap.matches("idle") && <Button onClick={() => actor.send({ type: "CREATE" })}>Create Account</Button>}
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
          <Button onClick={() => void qc.invalidateQueries({ queryKey: qk.ownerAccounts(owner) })}>Continue</Button>
        </Notice>
      )}
    </Card>
  );
}

/** Add an Account the log scan missed (e.g. created before the scanned block range) by its address. */
export function AddAccountForm({ owner }: { owner: `0x${string}` }) {
  const protocol = useProtocol().data;
  const select = useSessionStore((s) => s.selectAccount);
  const remember = useSessionStore((s) => s.rememberAccounts);
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const add = async () => {
    setMessage(null);
    if (!protocol) return;
    if (!/^0x[0-9a-fA-F]{40}$/.test(text)) return setMessage("Not an address");
    try {
      const accountOwner = await readAccountOwner(protocol.factory, text as `0x${string}`);
      if (!accountOwner) return setMessage("That isn't an Account created by the protocol");
      if (accountOwner.toLowerCase() !== owner.toLowerCase()) return setMessage("That Account belongs to someone else");
      remember(owner, [accountOwner]);
      select(owner, accountOwner);
      setText("");
      await qc.invalidateQueries({ queryKey: qk.ownerAccounts(owner) });
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <details className="mt-1 text-sm">
      <summary>Already have an Account? Add it by address</summary>
      <input className="border px-1" value={text} onChange={(e) => setText(e.target.value.trim())} placeholder="0x…" />{" "}
      <Button onClick={() => void add()}>Add</Button>
      {message && <Notice kind="error">{message}</Notice>}
    </details>
  );
}

/** Pick between the wallet's Accounts. */
export function AccountPicker({ owner, selected }: { owner: `0x${string}`; selected: `0x${string}` }) {
  const { data: accounts } = useOwnerAccounts(owner);
  const select = useSessionStore((s) => s.selectAccount);

  return (
    <div className="mb-4 text-sm">
      <label>
        Account:{" "}
        <select className="border" value={selected} onChange={(e) => select(owner, e.target.value as `0x${string}`)}>
          {(accounts ?? [selected]).map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </label>
      <AddAccountForm owner={owner} />
    </div>
  );
}
