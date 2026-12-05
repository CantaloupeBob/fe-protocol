import { BPS, ORACLE_PRICE_DECIMALS, RAY_DECIMALS, USDC_DECIMALS } from "@/config/constants";
import { D, dec, fromUnits, ZERO, type Dec } from "@/lib/decimal";
import type { LenderRaw, MarketRaw } from "@/services/chain/market";

/** Caps of type(uint256).max mean "no cap". Anything above 2^128 is treated that way. */
const UNLIMITED = 2n ** 128n;

export interface MarketView {
  totalSupplied: Dec;
  totalBorrowed: Dec;
  /** Idle USDC in the pool: what lenders can withdraw and borrowers can borrow. */
  available: Dec;
  /** 0..1 */
  utilization: Dec;
  /** Annual, 0..1 */
  borrowApr: Dec;
  /** Annual, 0..1. Lenders earn the borrow interest pro rata (there is no protocol fee in the contracts). */
  supplyApr: Dec;
  /** 0..1 */
  ltv: Dec;
  liquidationThreshold: Dec;
  liquidationBonus: Dec;
  depositCap: Dec | null;
  borrowCap: Dec | null;
}

const ray = (v: bigint) => fromUnits(v, RAY_DECIMALS);
const bps = (v: bigint) => dec(v).div(BPS);
const usdc = (v: bigint) => fromUnits(v, USDC_DECIMALS);
const cap = (v: bigint) => (v >= UNLIMITED ? null : usdc(v));

export function toMarketView(raw: MarketRaw): MarketView {
  const utilization = ray(raw.utilization);
  const borrowApr = ray(raw.borrowRate);
  return {
    totalSupplied: usdc(raw.totalAssets),
    totalBorrowed: usdc(raw.totalDebt),
    available: usdc(raw.availableAssets),
    utilization,
    borrowApr,
    supplyApr: supplyApr(borrowApr, utilization),
    ltv: bps(raw.ltv),
    liquidationThreshold: bps(raw.liquidationThreshold),
    liquidationBonus: bps(raw.liquidationBonus),
    depositCap: cap(raw.depositCap),
    borrowCap: cap(raw.borrowCap),
  };
}

/** Utilization is clamped to 0..1: it can momentarily read slightly above 1 from rounding, which would overstate yield. */
export const supplyApr = (borrowApr: Dec, utilization: Dec): Dec =>
  borrowApr.mul(utilization.lt(0) ? ZERO : utilization.gt(1) ? new D(1) : utilization);

export interface LenderView {
  /** USDC the lender's pool shares are worth. */
  supplied: Dec;
  withdrawable: Dec;
  depositable: Dec;
  walletUsdc: Dec;
  allowance: Dec;
}

export function toLenderView(raw: LenderRaw): LenderView {
  return {
    supplied: usdc(raw.assets),
    withdrawable: usdc(raw.maxWithdraw),
    depositable: raw.maxDeposit >= UNLIMITED ? new D("1e30") : usdc(raw.maxDeposit),
    walletUsdc: usdc(raw.usdcBalance),
    allowance: raw.usdcAllowance >= UNLIMITED ? new D("1e30") : usdc(raw.usdcAllowance),
  };
}

export function validateDeposit(amount: Dec | null, lender: LenderView): string | null {
  if (!amount || amount.lte(0)) return "Enter an amount";
  if (amount.decimalPlaces() > USDC_DECIMALS) return `USDC has ${USDC_DECIMALS} decimals`;
  if (amount.gt(lender.walletUsdc)) return "Not enough USDC in your wallet";
  if (amount.gt(lender.depositable)) return "Exceeds the pool's deposit cap";
  return null;
}

export function validateWithdraw(amount: Dec | null, lender: LenderView): string | null {
  if (!amount || amount.lte(0)) return "Enter an amount";
  if (amount.decimalPlaces() > USDC_DECIMALS) return `USDC has ${USDC_DECIMALS} decimals`;
  if (amount.gt(lender.supplied)) return "More than you have supplied";
  if (amount.gt(lender.withdrawable)) return "The pool doesn't have that much idle USDC right now";
  return null;
}

/** USD value of `amount` whole tokens at an oracle price. */
export const usdValue = (amount: Dec, price: bigint): Dec =>
  amount.mul(fromUnits(price, ORACLE_PRICE_DECIMALS));

export { ZERO };
