import { useState } from "react";
import { Card, Segmented } from "@/components/ui";
import { AccountGate } from "@/features/account/AccountGate";
import { CommandHistory, OpenOrders, PositionsTable, useRefreshOnCommandDone } from "@/features/trade/Activity";
import { TradeTicket } from "@/features/trade/TradeTicket";
import { TriggerList } from "@/features/trade/TriggerOrderForm";
import { max, ZERO } from "@/lib/decimal";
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
  const [activity, setActivity] = useState<ActivityTab>("positions");

  if (!bundle || !funds) return <p className="empty">Loading your Account…</p>;

  const activeTriggers = triggers?.filter((t) => t.status === "active") ?? [];
  // BTC units that offset BTC pledged as collateral plus Hyperliquid spot, net of BTC shorts already open.
  const { colAmount, colPrice, coreSpot } = bundle.position;
  const spotUnits = colPrice && colPrice.gt(0) ? (coreSpot ?? ZERO).div(colPrice) : ZERO;
  const openShortUnits = (hl?.perp.positions ?? [])
    .filter((p) => p.coin === "BTC" && p.size.isNegative())
    .reduce((s, p) => s.plus(p.size.abs()), ZERO);
  const hedgeUnits = max(colAmount.plus(spotUnits).minus(openShortUnits), ZERO);
  const tradingEnabled = funds.agent === "approved";
  const positions = hl?.perp.positions ?? [];
  const openOrders = hl?.openOrders ?? 0;
  const count = (n: number) => (n > 0 ? <span className="ml-1.5 text-slate-soft">{n}</span> : null);

  return (
    <>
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
                hedgeUnits={hedgeUnits}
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
              <PositionsTable account={account} positions={positions} tradingEnabled={tradingEnabled} />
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
