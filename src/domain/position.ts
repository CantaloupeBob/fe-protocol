import { BTC_DECIMALS, ORACLE_PRICE_DECIMALS, USDC_DECIMALS } from "@/config/constants";
import { dec, fromUnits, max, ZERO, type Dec } from "@/lib/decimal";
import type { AccountRaw } from "@/services/chain/account";
import type { MarketView } from "./market";

export interface PositionView {
  /** Pledged collateral (whole BTC). */
  colAmount: Dec;
  /** USD per BTC. null if the oracle can't be read. */
  colPrice: Dec | null;
  usdcPrice: Dec;
  colValueUsd: Dec;
  /** USDC owed, including accrued interest. */
  debt: Dec;
  debtUsd: Dec;
  /** USDC the Creditor counts on Core (6 dp -> whole USDC). null if the precompiles failed. */
  coreSpot: Dec | null;
  corePerpEquity: Dec | null;
  /** Core spot + perp equity (perp can be negative). */
  coreNetUsd: Dec;
  /** Pledged collateral + Core net, floored at 0: the Creditor's "collateral value". */
  totalCollateralUsd: Dec;
  /** Highest debt (USD) allowed by LTV, and the debt at which liquidation becomes possible. */
  maxDebtUsd: Dec;
  liquidatableDebtUsd: Dec;
  /** USDC more that can be borrowed right now (before pool liquidity limits). */
  borrowHeadroom: Dec;
  /** null when there's no debt. <= 1 means liquidatable. */
  healthFactor: Dec | null;
  currentLtv: Dec | null;
  /** BTC price at which the loan becomes liquidatable, holding everything else equal. */
  liquidationPrice: Dec | null;
  inLiquidation: boolean;
  /** The pool/collateral this Account's single loan is bound to is unset or matches ours. */
  hasLoan: boolean;
}

export function toPositionView(raw: AccountRaw, market: MarketView): PositionView {
  const colAmount = fromUnits(raw.loan.colAmount, BTC_DECIMALS);
  const colPrice = raw.colPrice ? fromUnits(raw.colPrice.price, ORACLE_PRICE_DECIMALS) : null;
  const usdcPrice = raw.usdcPrice ? fromUnits(raw.usdcPrice.price, ORACLE_PRICE_DECIMALS) : dec(1);
  const debt = fromUnits(raw.debt, USDC_DECIMALS);
  const debtUsd = debt.mul(usdcPrice);

  const coreSpot = raw.core ? fromUnits(raw.core.spotUsdc, USDC_DECIMALS) : null;
  const corePerpEquity = raw.core ? fromUnits(raw.core.perpEquityUsdc, USDC_DECIMALS) : null;
  const coreNetUsd = (coreSpot ?? ZERO).plus(corePerpEquity ?? ZERO);

  const colValueUsd = colPrice ? colAmount.mul(colPrice) : ZERO;
  const totalCollateralUsd = max(colValueUsd.plus(coreNetUsd), ZERO);

  const maxDebtUsd = totalCollateralUsd.mul(market.ltv);
  const liquidatableDebtUsd = totalCollateralUsd.mul(market.liquidationThreshold);

  const hasDebt = debtUsd.gt(0);
  const healthFactor = hasDebt ? liquidatableDebtUsd.div(debtUsd) : null;
  const currentLtv = hasDebt && totalCollateralUsd.gt(0) ? debtUsd.div(totalCollateralUsd) : null;

  const liquidationPrice =
    hasDebt && colAmount.gt(0) && market.liquidationThreshold.gt(0)
      ? max(debtUsd.div(market.liquidationThreshold).minus(coreNetUsd), ZERO).div(colAmount)
      : null;

  return {
    colAmount,
    colPrice,
    usdcPrice,
    colValueUsd,
    debt,
    debtUsd,
    coreSpot,
    corePerpEquity,
    coreNetUsd,
    totalCollateralUsd,
    maxDebtUsd,
    liquidatableDebtUsd,
    borrowHeadroom: max(maxDebtUsd.minus(debtUsd), ZERO).div(usdcPrice),
    healthFactor,
    currentLtv,
    liquidationPrice,
    inLiquidation: raw.inLiquidation,
    hasLoan: raw.loan.creditor !== "0x0000000000000000000000000000000000000000",
  };
}
