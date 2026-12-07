import type { Address } from "viem";
import {
  API_DECIMAL_PATTERN,
  HL_MIN_ORDER_NOTIONAL_USDC,
  TRIGGER_LIMITS as L,
  TRIGGER_MARGIN_BUFFER,
} from "@/config/constants";
import { dec, parseAmountInput, toApiDecimal, type Dec } from "@/lib/decimal";
import type { CreateTriggerBody, TriggerCondition } from "@/services/api/resources";

export interface TriggerDraft {
  asset: string;
  isLong: boolean;
  /** Notional USDC (not margin). Used when `sizeMode` is "usdc". */
  sizeUsdc: string;
  /** Whole units of the asset (e.g. BTC). Used when `sizeMode` is "units": fixed exposure whatever the price at fire time. */
  sizeBase: string;
  sizeMode: "usdc" | "units";
  leverage: string;
  marginMode: "cross" | "isolated";
  reduceOnly: boolean;
  maxSlippageBps: string;
  takeProfitPct: string;
  stopLossPct: string;
  /** `datetime-local` value or "". */
  expiresAt: string;
  conditionType: "price" | "price_move";
  triggerPrice: string;
  priceDirection: "above" | "below";
  /** Percent price move (e.g. "0.5"), converted to bps for the API. */
  movePct: string;
  /** Window in seconds, converted to ms for the API. */
  windowSec: string;
  moveDirection: "up" | "down";
}

export const emptyTriggerDraft = (asset = "BTC"): TriggerDraft => ({
  asset,
  isLong: false,
  sizeUsdc: "",
  sizeBase: "",
  sizeMode: "usdc",
  leverage: "5",
  marginMode: "cross",
  reduceOnly: false,
  maxSlippageBps: String(L.defaultSlippageBps),
  takeProfitPct: "",
  stopLossPct: "",
  expiresAt: "",
  conditionType: "price",
  triggerPrice: "",
  priceDirection: "above",
  movePct: "0.5",
  windowSec: "60",
  moveDirection: "down",
});

export type TriggerField = keyof TriggerDraft;

export interface TriggerContext {
  /** Current Hyperliquid mid price of `draft.asset`. */
  mid: Dec | null;
  /** Free perp margin (withdrawable). */
  perpFree: Dec;
  /** Max leverage of the asset on Hyperliquid. */
  assetMaxLeverage: number | null;
  now: number;
}

export interface TriggerValidation {
  errors: Partial<Record<TriggerField, string>>;
  warnings: string[];
  /** Margin the backend will require when the trigger fires: notional / leverage + 2% buffer. */
  marginRequired: Dec | null;
  valid: boolean;
}

/** Percent -> whole basis points; seconds -> whole ms. null when not a number. */
export function moveBpsOf(pct: string): number | null {
  const n = parseAmountInput(pct);
  return n ? n.mul(100).toDecimalPlaces(0, 4).toNumber() : null;
}
export function windowMsOf(sec: string): number | null {
  const n = parseAmountInput(sec);
  return n ? n.mul(1000).toDecimalPlaces(0, 4).toNumber() : null;
}

const isIntegerString = (s: string) => /^\d+$/.test(s.trim());

function parsePct(value: string, name: string, errors: Partial<Record<TriggerField, string>>, key: TriggerField) {
  if (value.trim() === "") return null;
  const n = parseAmountInput(value);
  if (!n || n.lte(0)) errors[key] = `${name} must be greater than 0`;
  else if (n.gt(L.maxPct)) errors[key] = `${name} can't exceed ${L.maxPct}%`;
  return n;
}

export type TradeDraft = Partial<Pick<TriggerDraft, "sizeBase" | "sizeMode">> &
  Pick<
  TriggerDraft,
  | "asset"
  | "isLong"
  | "sizeUsdc"
  | "leverage"
  | "marginMode"
  | "reduceOnly"
  | "maxSlippageBps"
  | "takeProfitPct"
  | "stopLossPct"
>;

export interface TradeValidation {
  errors: Partial<Record<TriggerField, string>>;
  warnings: string[];
  /** Margin required: notional / leverage + the backend's 2% buffer. null until size and leverage parse. */
  marginRequired: Dec | null;
  /** Free perp margin is below `marginRequired` (never true for reduce-only). */
  marginShort: boolean;
}

/** The part of a trade shared by triggers and immediate market orders. */
export function validateTradeFields(d: TradeDraft, ctx: TriggerContext): TradeValidation {
  const errors: Partial<Record<TriggerField, string>> = {};
  const warnings: string[] = [];

  if (!d.asset) errors.asset = "Choose an asset";

  // Notional estimate: exact in USDC mode, at the current mid in units mode.
  const units = d.sizeMode === "units";
  const sizeKey = units ? "sizeBase" : "sizeUsdc";
  const size = parseAmountInput(units ? (d.sizeBase ?? "") : d.sizeUsdc);
  const notional = size && units ? (ctx.mid ? size.mul(ctx.mid) : null) : size;
  if (!size || size.lte(0)) errors[sizeKey] = "Enter a position size";
  else if (!API_DECIMAL_PATTERN.test(toApiDecimal(size))) errors[sizeKey] = "Size is too large";
  else if (notional && notional.lt(HL_MIN_ORDER_NOTIONAL_USDC)) {
    errors[sizeKey] = `Hyperliquid's minimum order is ${HL_MIN_ORDER_NOTIONAL_USDC} USDC notional`;
  }

  const leverage = isIntegerString(d.leverage) ? Number(d.leverage) : NaN;
  if (!Number.isInteger(leverage) || leverage < 1) errors.leverage = "Whole number, at least 1";
  else if (leverage > L.maxLeverage) errors.leverage = `At most ${L.maxLeverage}x`;
  else if (ctx.assetMaxLeverage !== null && leverage > ctx.assetMaxLeverage) {
    errors.leverage = `${d.asset} allows at most ${ctx.assetMaxLeverage}x`;
  }

  const slippage = isIntegerString(d.maxSlippageBps) ? Number(d.maxSlippageBps) : NaN;
  if (!Number.isInteger(slippage) || slippage < 1 || slippage > L.maxSlippageBps) {
    errors.maxSlippageBps = `Between 1 and ${L.maxSlippageBps} bps`;
  }

  parsePct(d.takeProfitPct, "Take profit", errors, "takeProfitPct");
  parsePct(d.stopLossPct, "Stop loss", errors, "stopLossPct");
  if (d.reduceOnly && (d.takeProfitPct.trim() || d.stopLossPct.trim())) {
    warnings.push("Take profit / stop loss on a reduce-only trigger have no position of their own to protect.");
  }

  let marginRequired: Dec | null = null;
  if (notional && notional.gt(0) && Number.isInteger(leverage) && leverage >= 1) {
    marginRequired = notional.div(leverage).mul(dec(1).plus(TRIGGER_MARGIN_BUFFER));
  }
  const marginShort = !d.reduceOnly && marginRequired !== null && marginRequired.gt(ctx.perpFree);

  return { errors, warnings, marginRequired, marginShort };
}

export function validateTriggerDraft(d: TriggerDraft, ctx: TriggerContext): TriggerValidation {
  const trade = validateTradeFields(d, ctx);
  const errors = { ...trade.errors };
  const warnings = [...trade.warnings];

  if (d.expiresAt) {
    const t = new Date(d.expiresAt).getTime();
    if (Number.isNaN(t)) errors.expiresAt = "Invalid date";
    else if (t <= ctx.now) errors.expiresAt = "Must be in the future";
  }

  if (d.conditionType === "price") {
    const price = parseAmountInput(d.triggerPrice);
    if (!price || price.lte(0)) errors.triggerPrice = "Enter a trigger price";
    else if (!API_DECIMAL_PATTERN.test(toApiDecimal(price))) errors.triggerPrice = "Price is too large";
    else if (ctx.mid) {
      const reached = d.priceDirection === "above" ? ctx.mid.gte(price) : ctx.mid.lte(price);
      if (reached) {
        errors.triggerPrice = `${d.asset} is already ${d.priceDirection === "above" ? "above" : "below"} this (now ${ctx.mid.toDecimalPlaces(2).toFixed()}); it would fire immediately`;
      }
    }
  } else {
    const bps = moveBpsOf(d.movePct);
    if (bps === null || bps < L.moveBps.min || bps > L.moveBps.max) {
      errors.movePct = `Between ${L.moveBps.min / 100} and ${L.moveBps.max / 100}%`;
    }
    const win = windowMsOf(d.windowSec);
    if (win === null || win < L.moveWindowMs.min || win > L.moveWindowMs.max) {
      errors.windowSec = `Between ${L.moveWindowMs.min / 1000} and ${L.moveWindowMs.max / 1000} seconds`;
    }
  }

  if (trade.marginShort && trade.marginRequired) {
    // Not an error: funds may arrive before it fires. But a trigger that fires without margin fails permanently.
    warnings.push(
      `You need about ${trade.marginRequired.toDecimalPlaces(2, 0).toFixed()} USDC free in perp when this fires (you have ${ctx.perpFree.toDecimalPlaces(2).toFixed()}). A trigger that fires without enough margin fails and isn't retried.`,
    );
  }

  return { errors, warnings, marginRequired: trade.marginRequired, valid: Object.keys(errors).length === 0 };
}

/** Only call with a draft that passed `validateTriggerDraft`. */
export function toCreateTriggerBody(d: TriggerDraft, accountAddress: Address): CreateTriggerBody {
  const optionalPct = (v: string) => (v.trim() === "" ? null : Number(v));
  const condition: TriggerCondition =
    d.conditionType === "price"
      ? { type: "price", triggerPrice: toApiDecimal(d.triggerPrice), direction: d.priceDirection }
      : { type: "price_move", moveBps: moveBpsOf(d.movePct)!, windowMs: windowMsOf(d.windowSec)!, direction: d.moveDirection };

  return {
    accountAddress,
    asset: d.asset,
    isLong: false, // protection only ever hedges with a short
    ...(d.sizeMode === "units" ? { sizeBase: toApiDecimal(d.sizeBase) } : { sizeUsdc: toApiDecimal(d.sizeUsdc) }),
    leverage: Number(d.leverage),
    marginMode: d.marginMode,
    reduceOnly: d.reduceOnly,
    maxSlippageBps: Number(d.maxSlippageBps),
    takeProfitPct: optionalPct(d.takeProfitPct),
    stopLossPct: optionalPct(d.stopLossPct),
    expiresAt: d.expiresAt ? new Date(d.expiresAt).toISOString() : null,
    condition,
  };
}
