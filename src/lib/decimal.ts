import Decimal from "decimal.js";

/**
 * All money maths goes through this Decimal. Never use JS numbers for amounts, prices or ratios.
 * - 50 significant digits is enough for 1e27 (ray) maths without losing the low digits
 * - ROUND_DOWN so an amount we display or submit is never larger than what the user has
 * - no exponent notation in toString, which the API's decimal-string pattern would reject
 */
export const D = Decimal.clone({
  precision: 50,
  rounding: Decimal.ROUND_DOWN,
  toExpNeg: -60,
  toExpPos: 60,
});
export type Dec = InstanceType<typeof D>;

export const ZERO = new D(0);

export function dec(value: Decimal.Value | bigint): Dec {
  return new D(typeof value === "bigint" ? value.toString() : value);
}

/** On-chain integer -> human amount, e.g. fromUnits(1_500_000n, 6) = 1.5 */
export function fromUnits(value: bigint, decimals: number): Dec {
  return dec(value).div(new D(10).pow(decimals));
}

/** Human amount -> on-chain integer, rounding down (never asks the contract for more than the user typed). */
export function toUnits(value: Decimal.Value | bigint, decimals: number): bigint {
  const v = dec(value);
  if (v.isNegative()) throw new Error("Amount cannot be negative");
  return BigInt(v.mul(new D(10).pow(decimals)).floor().toFixed(0));
}

/** Ray (1e27) fixed point -> Decimal */
export const fromRay = (value: bigint): Dec => fromUnits(value, 27);

/**
 * Parses text typed into an amount field. Returns null for anything that isn't a plain non-negative decimal
 * (including "" and "."), so callers can distinguish "empty" from "zero".
 */
export function parseAmountInput(text: string): Dec | null {
  const t = text.trim();
  if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
  return new D(t);
}

export const min = (a: Dec, b: Dec): Dec => (a.lessThan(b) ? a : b);
export const max = (a: Dec, b: Dec): Dec => (a.greaterThan(b) ? a : b);

/** Truncates (never rounds up) to `dp` places and drops trailing zeros. */
export function fmt(value: Dec | null | undefined, dp = 2, mode: Decimal.Rounding = Decimal.ROUND_DOWN): string {
  if (!value) return "-";
  const fixed = value.toDecimalPlaces(dp, mode).toFixed(dp);
  const [int = "0", frac = ""] = fixed.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmed = frac.replace(/0+$/, "");
  return trimmed ? `${grouped}.${trimmed}` : grouped;
}

export const fmtUsd = (value: Dec | null | undefined, dp = 2): string =>
  value ? `$${fmt(value, dp)}` : "-";

/** For amounts the user must have or that are locked/at risk: rounds away from zero so they are never understated. */
export const fmtUsdUp = (value: Dec | null | undefined, dp = 2): string =>
  value ? `$${fmt(value, dp, Decimal.ROUND_UP)}` : "-";

export const fmtPct = (ratio: Dec | null | undefined, dp = 2): string =>
  ratio ? `${fmt(ratio.mul(100), dp)}%` : "-";

/**
 * Strips everything but digits and one decimal point, for number inputs. A lone comma is a decimal comma;
 * commas next to a point are thousands separators (pasted "1,000.5").
 */
export function sanitizeNumeric(raw: string): string {
  const s = (raw.includes(".") ? raw.replace(/,/g, "") : raw.replace(",", ".")).replace(/[^0-9.]/g, "");
  const i = s.indexOf(".");
  return i === -1 ? s : s.slice(0, i + 1) + s.slice(i + 1).replace(/\./g, "");
}

/** Annual percentage yield from a nominal annual rate, compounded continuously (the pool accrues every second). */
export const toApy = (apr: Dec): Dec => D.exp(apr).minus(1);

/** A rate that is non-zero but too small to show at 2 dp reads "<0.01%" rather than a misleading "0%". */
export function fmtApr(ratio: Dec | null | undefined): string {
  if (!ratio) return "-";
  const pct = ratio.mul(100);
  if (pct.gt(0) && pct.lt("0.01")) return "<0.01%";
  return fmtPct(ratio);
}

/** Formats for the API: plain decimal string, no exponent, at most 12 fractional digits. */
export function toApiDecimal(value: Decimal.Value): string {
  return dec(value).toDecimalPlaces(12, Decimal.ROUND_DOWN).toFixed();
}
