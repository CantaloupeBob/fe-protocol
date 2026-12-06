import { useState } from "react";
import { Card, Segmented } from "@/components/ui";
import { deriveJourney, type JourneyStep } from "@/domain/journey";
import { AccountGate } from "@/features/account/AccountGate";
import { CommandHistory, OpenOrders, PositionsTable, useRefreshOnCommandDone } from "@/features/trade/Activity";
import { TradeTicket } from "@/features/trade/TradeTicket";
import { TriggerList } from "@/features/trade/TriggerOrderForm";
import { useAccountBundle, useCommands, useFunds, useHlState, useTriggers } from "@/queries";
import { ActionPanel, type ActionTab } from "./BorrowRepay";
import { FundsPanel } from "./FundsPanel";
import { PositionPanel } from "./PositionPanel";

export function BorrowPage(_props: { path?: string }) {
  return (
    <AccountGate
      title="Borrow"
      subtitle="Borrow USDC against BTC, put it to work as perp margin, and manage the whole position in one place."
      verb="borrow"
    >
      {({ user, account }) => <Dashboard key={account} user={user} account={account} />}
    </AccountGate>
  );
}

type ActivityTab = "positions" | "orders" | "triggers" | "history";

function Dashboard({ user, account }: { user: `0x${string}`; account: `0x${string}` }) {
  const bundle = useAccountBundle(account);
  const funds = useFunds(user, account);
  const hl = useHlState(account).data;
  const triggers = useTriggers(user, account).data;
  const commands = useCommands(user, account).data;
  useRefreshOnCommandDone(commands);

  const [tab, setTab] = useState<ActionTab>("borrow");
  const [asset, setAsset] = useState("BTC");
  const [activity, setActivity] = useState<ActivityTab>("positions");

  if (!bundle || !funds) return <p className="empty">Loading your Account…</p>;

  const activeTriggers = triggers?.filter((t) => t.status === "active") ?? [];
  const journey = deriveJourney({
    position: bundle.position,
    funds,
    triggerCount: triggers?.filter((t) => t.status === "active" || t.status === "executed").length ?? 0,
  });
  const tradingEnabled = funds.agent === "approved";
  const positions = hl?.perp.positions ?? [];
  const openOrders = hl?.openOrders ?? 0;
  const count = (n: number) => (n > 0 ? <span className="ml-1.5 text-slate-soft">{n}</span> : null);

  const pickMarket = (coin: string) => {
    setAsset(coin);
    setTab("trade");
  };

  return (
    <>
      <Journey steps={journey} onTrade={() => setTab("trade")} />
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:grid-rows-[auto_auto_1fr] [&_.panel]:mb-0">
        <div className="min-w-0 lg:col-start-1">
          <PositionPanel position={bundle.position} market={bundle.market} hl={hl} perpFree={funds.perpFree} />
        </div>

        <div className="sticky-col min-w-0 lg:col-start-2 lg:row-start-1 lg:row-span-3">
          <ActionPanel
            user={user}
            account={account}
            bundle={bundle}
            tab={tab}
            onTab={setTab}
            tradeBadge={positions.length}
            trade={
              <TradeTicket
                user={user}
                account={account}
                coreActive={bundle.raw.coreActive}
                funds={funds}
                asset={asset}
                onAsset={setAsset}
              />
            }
          />
        </div>

        <div className="min-w-0 lg:col-start-1">
          <Card className="panel-tight">
            <Segmented
              variant="tabs"
              value={activity}
              onChange={setActivity}
              options={[
                { value: "positions", label: <>Positions{count(positions.length)}</> },
                { value: "orders", label: <>Orders{count(openOrders)}</> },
                { value: "triggers", label: <>Triggers{count(activeTriggers.length)}</> },
                { value: "history", label: "History" },
              ]}
            />
            {activity === "positions" && (
              <PositionsTable account={account} positions={positions} tradingEnabled={tradingEnabled} onSelect={pickMarket} />
            )}
            {activity === "orders" && <OpenOrders account={account} count={openOrders} tradingEnabled={tradingEnabled} />}
            {activity === "triggers" && <TriggerList user={user} account={account} />}
            {activity === "history" && <CommandHistory commands={commands} />}
          </Card>
        </div>

        <div className="min-w-0 lg:col-start-1">
          <FundsPanel account={account} bundle={bundle} funds={funds} />
        </div>
      </div>
    </>
  );
}

/** Steps after the loan happen in the Trade tab. */
const ON_TRADE = new Set(["agent", "perp", "trigger"]);

/** Compact progress through the setup path; disappears once everything is done. */
function Journey({ steps, onTrade }: { steps: JourneyStep[]; onTrade: () => void }) {
  const current = steps.find((s) => s.state === "current");
  if (!current) return null;
  return (
    <Card className="panel-tight !mb-6">
      <ol className="stepper">
        {steps.map((s, i) => (
          <li key={s.id} className="step" data-state={s.state} aria-current={s.state === "current" ? "step" : undefined}>
            <span className="step-num">{String(i + 1).padStart(2, "0")}</span>
            {s.title}
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2 text-sm">
        <p className="min-w-0">
          <span className="text-lime">Next · </span>
          {current.title}. <span className="text-fog">{current.hint}</span>
        </p>
        {ON_TRADE.has(current.id) && (
          <button type="button" className="link-btn text-xs uppercase tracking-[0.16em]" onClick={onTrade}>
            Open Trade tab →
          </button>
        )}
      </div>
    </Card>
  );
}
