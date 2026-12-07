import type { Address } from "viem";
import { Token } from "@/components/Token";
import { Disclosure, Notice } from "@/components/ui";
import { SpotPerpTransfer } from "@/features/borrow/FundsPanel";
import type { FundsSnapshot } from "@/domain/funds";
import { fmt, type Dec } from "@/lib/decimal";
import { useMids, usePerpMarkets } from "@/queries";
import { AgentPanel } from "./AgentPanel";
import { TriggerOrderForm } from "./TriggerOrderForm";

/** Collateral is BTC, so BTC-PERP is the only market traded. */
const ASSET = "BTC";

/** The trigger-order ticket, shown as the "Protection" tab of the Borrow action card. */
export function TradeTicket({
  user,
  account,
  coreActive,
  funds,
  hedgeUnits,
}: {
  user: Address;
  account: Address;
  coreActive: boolean;
  funds: FundsSnapshot;
  hedgeUnits: Dec;
}) {
  const markets = usePerpMarkets().data;
  const mid = useMids().data?.[ASSET];
  const maxLev = markets?.find((m) => m.name === ASSET)?.maxLeverage;
  const tradingEnabled = funds.agent === "approved";

  return (
    <div>
      <p className="stat-label mb-3">
        <Token symbol="Hyperliquid" size={14}>
          Hedge market
        </Token>
        <span
          className="ml-2 cursor-help normal-case"
          tabIndex={0}
          aria-label="About protection"
          title="Protect your loan from liquidation. Set a trigger that opens a short hedge on Hyperliquid when BTC falls or moves fast, so losses on your collateral are offset. Only free perp margin can fund it."
        >
          ⓘ
        </span>
      </p>
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm uppercase tracking-[0.12em]">{ASSET}-PERP</p>
        <div className="shrink-0 text-right">
          <p className="text-xl font-extralight tabular-nums">
            {mid ? fmt(mid, 2) : "-"}
          </p>
          <p className="stat-label">
            {maxLev ? `Up to ${maxLev}x` : "Mid price"}
          </p>
        </div>
      </div>

      {!coreActive && (
        <div className="mt-5">
          <Notice kind="warn">
            Nothing is bridged to Hyperliquid, so trading stays disabled until you bridge funds (first bridge costs a 1
            USDC activation fee).
          </Notice>
        </div>
      )}

      <div className="my-5">
        <AgentPanel account={account} coreActive={coreActive} bare />
      </div>

      <div className="mt-5">
        <TriggerOrderForm
          user={user}
          account={account}
          asset={ASSET}
          tradingEnabled={tradingEnabled}
          perpFree={funds.perpFree}
          hedgeUnits={hedgeUnits}
        />
      </div>

      <div className="mt-6">
        <Disclosure title="Move between spot and perp">
          <SpotPerpTransfer account={account} funds={funds} />
        </Disclosure>
      </div>
    </div>
  );
}
