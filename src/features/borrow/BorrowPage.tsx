import { useAccount } from "wagmi";
import { Card, Notice } from "@/components/ui";
import { deriveJourney, type JourneyStepId } from "@/domain/journey";
import { userMessage } from "@/lib/errors";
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
import { AccountPicker, CreateAccountPanel } from "./CreateAccount";
import { FundsPanel } from "./FundsPanel";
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
    return <Notice kind="error">Couldn't read the protocol contracts: {userMessage(protocol.error)}</Notice>;
  }
  if (accounts.isLoading || protocol.isLoading) {
    return <Card title="Borrow">Looking for your Accounts…</Card>;
  }

  const account = selected && accounts.data?.includes(selected) ? selected : accounts.data?.[0];
  if (!account) {
    return (
      <div>
        {accounts.error && (
          <Notice kind="warn">
            Couldn't read your existing Accounts ({userMessage(accounts.error)}). Reload to try again before creating a new one.
          </Notice>
        )}
        <CreateAccountPanel />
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

  const next = journey.find((s) => s.state === "current");

  return (
    <div>
      <PositionPanel position={bundle.position} market={bundle.market} />
      <NextStepHint step={next} ids={["loan"]} />
      <BorrowRepayPanel user={user} account={account} bundle={bundle} />
      <NextStepHint step={next} ids={["bridge", "perp"]} />
      <FundsPanel account={account} bundle={bundle} funds={funds} />
      <NextStepHint step={next} ids={["agent"]} />
      <AgentPanel account={account} coreActive={bundle.raw.coreActive} />
      <TradePanel
        user={user}
        account={account}
        tradingEnabled={funds.agent === "approved"}
        perpFree={funds.perpFree}
      />
      <NextStepHint step={next} ids={["trigger"]} />
      <TriggersPanel
        user={user}
        account={account}
        tradingEnabled={funds.agent === "approved"}
        perpFree={funds.perpFree}
      />
    </div>
  );
}

/** Points at the panel below when it holds the user's next action, so no separate checklist is needed. */
function NextStepHint({ step, ids }: { step?: { id: JourneyStepId; title: string; hint: string }; ids: JourneyStepId[] }) {
  if (!step || !ids.includes(step.id)) return null;
  return (
    <div className="mb-1 border-l-4 pl-2">
      <Notice>
        <strong>Next: {step.title}.</strong> {step.hint}
      </Notice>
    </div>
  );
}
