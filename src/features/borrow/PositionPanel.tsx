import { Card, Notice, Stat, StatGrid } from "@/components/ui";
import type { PositionView } from "@/domain/position";
import { fmt, fmtPct, fmtUsd } from "@/lib/decimal";
import type { MarketView } from "@/domain/market";

export function PositionPanel({ position, market }: { position: PositionView; market: MarketView }) {
  const hf = position.healthFactor;
  const risk =
    position.inLiquidation
      ? "being liquidated"
      : hf === null
        ? "no debt"
        : hf.lte(1)
          ? "liquidatable"
          : hf.lt(1.1)
            ? "at risk"
            : "healthy";

  return (
    <Card title="Your loan">
      {position.inLiquidation && <Notice kind="error">This account is being liquidated. Borrowing and withdrawals are blocked.</Notice>}
      <StatGrid>
        <Stat hero label="Health factor" value={hf ? fmt(hf, 2) : "-"} hint={risk} />
        <Stat hero label="Debt" value={`${fmt(position.debt, 6)} USDC`} hint="includes accrued interest" />
        <Stat hero label="Current LTV" value={fmtPct(position.currentLtv)} hint={`max ${fmtPct(market.ltv, 0)}`} />
      </StatGrid>
      <div className="mt-4" />
      <StatGrid>
        <Stat label="Collateral" value={`${fmt(position.colAmount, 8)} mBTC`} hint={fmtUsd(position.colValueUsd)} />
        <Stat label="BTC price (oracle)" value={position.colPrice ? fmtUsd(position.colPrice) : "unavailable"} />
        <Stat
          label="Hyperliquid balance counted as collateral"
          value={fmtUsd(position.coreNetUsd)}
          hint={`spot ${fmtUsd(position.coreSpot)} + perp equity ${fmtUsd(position.corePerpEquity)}`}
        />
        <Stat label="Total collateral value" value={fmtUsd(position.totalCollateralUsd)} />
        <Stat label="Liquidation price (BTC)" value={position.liquidationPrice ? fmtUsd(position.liquidationPrice) : "-"} />
        <Stat label="Can still borrow" value={`${fmt(position.borrowHeadroom, 2)} USDC`} />
      </StatGrid>
      <Notice kind="info">
        Trading losses on Hyperliquid reduce your collateral value, so you can be liquidated by trading losses and not
        only by a falling BTC price.
      </Notice>
    </Card>
  );
}
