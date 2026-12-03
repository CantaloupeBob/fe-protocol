import { useAccount } from "wagmi";
import { Card, Notice } from "@/components/ui";
import { deriveJourney } from "@/domain/journey";
import {
  useAccountBundle,
  useFunds,
  useOwnerAccounts,
  useProtocol,
  useTriggers,
} from "@/queries";
import { selectedAccountOf, useSessionStore } from "@/store/session";
import { AgentPanel } from "./AgentPanel";
import { BorrowRepayPanel } from "./BorrowRepay";
import { AccountPicker, AddAccountForm, CreateAccountPanel } from "./CreateAccount";
import { FundsPanel } from "./FundsPanel";
import { Journey } from "./Journey";
import { PositionPanel } from "./PositionPanel";
import { TradePanel } from "./TradePanel";
import { TriggersPanel } from "./TriggersPanel";

export function BorrowPage(_props: { path?: string }) {
  const { address } = useAccount();
  const protocol = useProtocol();
  const accounts = useOwnerAccounts(address);
  const selected = useSessionStore(selectedAccountOf(address));

  if (!address) {
    return (
      <Card title="Borrow">
        <Notice>Connect your wallet to borrow.</Notice>
      </Card>
    );
  }
  if (protocol.error) {
    return <Notice kind="error">Couldn't read the protocol contracts: {protocol.error.message}</Notice>;
  }
  if (accounts.isLoading || protocol.isLoading) {
    return <Card title="Borrow">Looking for your Accounts… (the first scan of chain logs can take a moment)</Card>;
  }

  const account = selected && accounts.data?.includes(selected) ? selected : accounts.data?.[0];
  if (!account) {
    return (
      <div>
        {accounts.error && (
          <Notice kind="warn">
            Couldn't scan for existing Accounts ({accounts.error.message}). If you already have one, add it by address
            below, or set VITE_FACTORY_FROM_BLOCK to the factory's deploy block.
          </Notice>
        )}
        <CreateAccountPanel />
        <AddAccountForm owner={address} />
      </div>
    );
  }

  return (
    <div>
      <AccountPicker owner={address} selected={account} />
      <Dashboard key={account} user={address} account={account} />
    </div>
  );
}

function Dashboard({ user, account }: { user: `0x${string}`; account: `0x${string}` }) {
  const bundle = useAccountBundle(account);
  const funds = useFunds(user, account);
  const triggers = useTriggers(user, account);

  if (!bundle || !funds) return <Card title="Your Account">Loading…</Card>;

  const journey = deriveJourney({
    position: bundle.position,
    funds,
    triggerCount: triggers.data?.filter((t) => t.status === "active" || t.status === "executed").length ?? 0,
  });

  return (
    <div>
      <Journey steps={journey} />
      <PositionPanel position={bundle.position} market={bundle.market} />
      <BorrowRepayPanel user={user} account={account} bundle={bundle} />
      <FundsPanel account={account} bundle={bundle} funds={funds} />
      <AgentPanel account={account} coreActive={bundle.raw.coreActive} />
      <TradePanel
        user={user}
        account={account}
        tradingEnabled={funds.agent === "approved"}
        perpFree={funds.perpFree}
      />
      <TriggersPanel
        user={user}
        account={account}
        tradingEnabled={funds.agent === "approved"}
        perpFree={funds.perpFree}
      />
    </div>
  );
}
