import { useState } from "react";
import type { Address } from "viem";
import { Token } from "@/components/Token";
import { Disclosure, Segmented } from "@/components/ui";
import { SpotPerpTransfer } from "@/features/borrow/FundsPanel";
import type { FundsSnapshot } from "@/domain/funds";
import { fmt } from "@/lib/decimal";
import { useMids, usePerpMarkets } from "@/queries";
import { AgentPanel } from "./AgentPanel";
import { MarketOrderForm } from "./MarketOrderForm";
import { TriggerOrderForm } from "./TriggerOrderForm";

type Ticket = "market" | "trigger";

/** The perp order ticket, shown as the "Trade" tab of the Borrow action card. */
export function TradeTicket({
  user,
  account,
  coreActive,
  funds,
  asset,
  onAsset,
}: {
  user: Address;
  account: Address;
  coreActive: boolean;
  funds: FundsSnapshot;
  asset: string;
  onAsset: (a: string) => void;
}) {
  const [ticket, setTicket] = useState<Ticket>("market");
  const markets = usePerpMarkets().data;
  const mid = useMids().data?.[asset];
  const maxLev = markets?.find((m) => m.name === asset)?.maxLeverage;
  const tradingEnabled = funds.agent === "approved";

  return (
    <div>
      <p className="stat-label mb-3">
        <Token symbol="Hyperliquid" size={14}>
          Hyperliquid perpetuals
        </Token>
      </p>
      <div className="flex items-center justify-between gap-4">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Market</span>
          <select
            className="market-select"
            value={asset}
            onChange={(e) => onAsset(e.target.value)}
          >
            {(markets ?? [{ name: asset }]).map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}-PERP
              </option>
            ))}
          </select>
        </label>
        <div className="shrink-0 text-right">
          <p className="text-xl font-extralight tabular-nums">
            {mid ? fmt(mid, 2) : "-"}
          </p>
          <p className="stat-label">
            {maxLev ? `Up to ${maxLev}x` : "Mid price"}
          </p>
        </div>
      </div>

      <div className="my-5">
        <AgentPanel account={account} coreActive={coreActive} bare />
      </div>

      <Segmented
        value={ticket}
        onChange={setTicket}
        options={[
          { value: "market", label: "Market" },
          { value: "trigger", label: "Trigger" },
        ]}
      />
      <div className="mt-5">
        {ticket === "market" ? (
          <MarketOrderForm
            account={account}
            asset={asset}
            tradingEnabled={tradingEnabled}
            perpFree={funds.perpFree}
          />
        ) : (
          <TriggerOrderForm
            user={user}
            account={account}
            asset={asset}
            tradingEnabled={tradingEnabled}
            perpFree={funds.perpFree}
          />
        )}
      </div>

      <div className="mt-6">
        <Disclosure title="Move between spot and perp">
          <SpotPerpTransfer account={account} funds={funds} />
        </Disclosure>
      </div>
    </div>
  );
}
