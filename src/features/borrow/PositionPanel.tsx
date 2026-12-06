import { Token } from "@/components/Token";
import { Card, Meter, Metrics, Notice, Row, Stat, healthTone } from "@/components/ui";
import type { PositionView } from "@/domain/position";
import { fmt, fmtApr, fmtPct, fmtUsd, ZERO, type Dec } from "@/lib/decimal";
import type { MarketView } from "@/domain/market";
import type { HlState } from "@/services/hl/info";

interface Props {
  position: PositionView;
  market: MarketView;
  /** Hyperliquid account state; when present the card also summarises perp trading. */
  hl?: HlState;
  perpFree?: Dec;
}

export function PositionPanel({ position, market, hl, perpFree }: Props) {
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
  const tone = position.inLiquidation ? "bad" : healthTone(hf);
  const ltv = position.currentLtv?.toNumber() ?? 0;
  const ltvTone = ltv >= market.liquidationThreshold.toNumber() ? "bad" : ltv >= market.ltv.toNumber() * 0.9 ? "warn" : undefined;

  return (
    <Card title="Your position">
      {position.inLiquidation && (
        <Notice kind="error">This account is being liquidated. Borrowing and withdrawals are blocked.</Notice>
      )}

      <Metrics>
        <Stat hero label="Health factor" value={hf ? fmt(hf, 2) : "∞"} hint={risk} tone={tone} />
        <Stat hero label="Total collateral" value={fmtUsd(position.totalCollateralUsd)} hint="WBTC + Hyperliquid" />
        <Stat hero label="Debt" value={fmtUsd(position.debtUsd)} hint={`${fmtApr(market.borrowApy)} APY`} />
        <Stat label="Can borrow" value={fmt(position.borrowHeadroom, 2)} hint="USDC" />
      </Metrics>

      <div className="mt-8">
        <div className="flex justify-between">
          <span className="stat-label">Loan to value</span>
          <span className="text-sm tabular-nums">{fmtPct(position.currentLtv)}</span>
        </div>
        <Meter
          value={ltv}
          tone={ltvTone}
          label="Loan to value"
          marks={[
            { at: market.ltv.toNumber(), label: `Max ${fmtPct(market.ltv, 0)}`, anchor: "end" },
            { at: market.liquidationThreshold.toNumber(), label: `Liq. ${fmtPct(market.liquidationThreshold, 0)}`, anchor: "start" },
          ]}
        />
      </div>

      <div className="mt-6 grid gap-x-10 md:grid-cols-2">
        <div>
          <p className="stat-label mb-1">Collateral</p>
          <Row label={<Token symbol="WBTC">WBTC pledged</Token>} value={`${fmt(position.colAmount, 8)}`} />
          <Row label="WBTC value" value={fmtUsd(position.colValueUsd)} />
          <Row label={<Token symbol="Hyperliquid">Hyperliquid balance</Token>} value={fmtUsd(position.coreNetUsd)} />
        </div>
        <div>
          <p className="stat-label mb-1 mt-6 md:mt-0">Risk</p>
          <Row label="BTC price (oracle)" value={position.colPrice ? fmtUsd(position.colPrice) : "unavailable"} />
          <Row label="Liquidation price (BTC)" value={position.liquidationPrice ? fmtUsd(position.liquidationPrice) : "-"} tone={tone === "bad" || tone === "warn" ? tone : undefined} />
          <Row label="Debt" value={`${fmt(position.debt, 6)} USDC`} />
        </div>
      </div>

      {hl && <PerpSummary position={position} hl={hl} perpFree={perpFree ?? ZERO} />}

      <p className="mt-5 text-xs text-slate-soft">
        Your Hyperliquid balance counts as collateral, so trading losses can trigger liquidation as well as a falling
        BTC price.
      </p>
    </Card>
  );
}

const pnlTone = (v: Dec) => (v.isNegative() ? "short" : v.gt(0) ? "long" : undefined);

/** Perp trading at a glance: equity, PnL, margin use, exposure, and where the collateral sits. */
function PerpSummary({ position, hl, perpFree }: { position: PositionView; hl: HlState; perpFree: Dec }) {
  const positions = hl.perp.positions;
  const pnl = positions.reduce((s, p) => s.plus(p.unrealizedPnl), ZERO);
  const long = positions.filter((p) => !p.size.isNegative()).reduce((s, p) => s.plus(p.positionValue), ZERO);
  const short = positions.filter((p) => p.size.isNegative()).reduce((s, p) => s.plus(p.positionValue), ZERO);
  const gross = long.plus(short);
  const equity = position.totalCollateralUsd;
  const leverage = equity.gt(0) ? gross.div(equity) : ZERO;
  const marginUse = hl.perp.accountValue.gt(0) ? hl.perp.marginUsed.div(hl.perp.accountValue).toNumber() : 0;

  const parts = [
    { label: "WBTC", value: position.colValueUsd, className: "bg-ivory-dim" },
    { label: "HL spot", value: position.coreSpot ?? ZERO, className: "bg-slate-soft" },
    { label: "HL perp", value: position.corePerpEquity ?? ZERO, className: "bg-lime" },
  ];
  const total = parts.reduce((s, p) => s.plus(p.value.gt(0) ? p.value : ZERO), ZERO);

  return (
    <div className="mt-8 border-t border-line pt-6">
      <p className="eyebrow">
        <Token symbol="Hyperliquid">Perp trading</Token>
      </p>
      <Metrics>
        <Stat label="Perp equity" value={fmtUsd(hl.perp.accountValue)} />
        <Stat label="Unrealized PnL" value={fmtUsd(pnl)} tone={pnlTone(pnl)} />
        <Stat label="Free margin" value={fmtUsd(perpFree)} />
        <Stat
          label="Open positions"
          value={positions.length}
          hint={positions.length ? `${fmtUsd(gross)} notional` : "none open"}
        />
      </Metrics>

      <div className="mt-6">
        <div className="flex justify-between">
          <span className="stat-label">Perp margin used</span>
          <span className="text-sm tabular-nums">{fmtUsd(hl.perp.marginUsed)}</span>
        </div>
        <Meter value={marginUse} tone={marginUse > 0.8 ? "bad" : marginUse > 0.6 ? "warn" : undefined} label="Perp margin used" />
      </div>

      <div className="mt-6 grid gap-x-10 md:grid-cols-2">
        <div>
          <Row label="Long exposure" value={<span className="tone-long">{fmtUsd(long)}</span>} />
          <Row label="Short exposure" value={<span className="tone-short">{fmtUsd(short)}</span>} />
        </div>
        <div>
          <Row label="Net exposure" value={fmtUsd(long.minus(short))} />
          <Row label="Effective leverage" value={`${fmt(leverage, 2)}x`} tone={leverage.gt(5) ? "warn" : undefined} />
        </div>
      </div>

      {total.gt(0) && (
        <div className="mt-6">
          <p className="stat-label mb-2">Where your collateral sits</p>
          <div className="flex h-1.5 overflow-hidden rounded-[1px] bg-line" role="img" aria-label="Collateral split">
            {parts.map((p) =>
              p.value.gt(0) ? (
                <span key={p.label} className={p.className} style={{ width: `${p.value.div(total).times(100).toNumber()}%` }} />
              ) : null,
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-fog">
            {parts.map((p) => (
              <span key={p.label} className="inline-flex items-center gap-1.5">
                <span className={`inline-block size-1.5 ${p.className}`} />
                {p.label} {fmtUsd(p.value)}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
