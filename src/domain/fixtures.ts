import { dec } from "@/lib/decimal";
import type { MarketView } from "./market";
import type { PositionView } from "./position";

export const market = (over: Partial<MarketView> = {}): MarketView => ({
  totalSupplied: dec("100000"),
  totalBorrowed: dec("20000"),
  available: dec("80000"),
  utilization: dec("0.2"),
  borrowApr: dec("0.05"),
  supplyApr: dec("0.01"),
  borrowApy: dec("0.0513"),
  supplyApy: dec("0.01005"),
  ltv: dec("0.75"),
  liquidationThreshold: dec("0.8"),
  liquidationBonus: dec("0.05"),
  depositCap: null,
  borrowCap: null,
  ...over,
});

/** No collateral, no debt, 1 BTC = $100,000. */
export const position = (over: Partial<PositionView> = {}): PositionView => ({
  colAmount: dec("0"),
  colPrice: dec("100000"),
  usdcPrice: dec("1"),
  colValueUsd: dec("0"),
  debt: dec("0"),
  debtUsd: dec("0"),
  coreSpot: dec("0"),
  corePerpEquity: dec("0"),
  coreNetUsd: dec("0"),
  totalCollateralUsd: dec("0"),
  maxDebtUsd: dec("0"),
  liquidatableDebtUsd: dec("0"),
  borrowHeadroom: dec("0"),
  healthFactor: null,
  currentLtv: null,
  liquidationPrice: null,
  inLiquidation: false,
  hasLoan: false,
  ...over,
});
