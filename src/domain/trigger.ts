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
  /** Notional USDC (not margin). */
  sizeUsdc: string;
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
  moveBps: string;
  windowMs: string;
  moveDirection: "up" | "down";
}

export const emptyTriggerDraft = (asset = "BTC"): TriggerDraft => ({
  asset,
  isLong: true,
  sizeUsdc: "",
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
  moveBps: "50",
  windowMs: "60000",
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

const isIntegerString = (s: string) => /^\d+$/.test(s.trim());

function parsePct(value: string, name: string, errors: Partial<Record<TriggerField, string>>, key: TriggerField) {
  if (value.trim() === "") return null;
  const n = parseAmountInput(value);
  if (!n || n.lte(0)) errors[key] = `${name} must be greater than 0`;
  else if (n.gt(L.maxPct)) errors[key] = `${name} can't exceed ${L.maxPct}%`;
  return n;
}

export type TradeDraft = Pick<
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

  const size = parseAmountInput(d.sizeUsdc);
  if (!size || size.lte(0)) errors.sizeUsdc = "Enter a position size";
  else if (!API_DECIMAL_PATTERN.test(toApiDecimal(size))) errors.sizeUsdc = "Size is too large";
  else if (size.lt(HL_MIN_ORDER_NOTIONAL_USDC)) {
    errors.sizeUsdc = `Hyperliquid's minimum order is ${HL_MIN_ORDER_NOTIONAL_USDC} USDC notional`;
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
  if (size && size.gt(0) && Number.isInteger(leverage) && leverage >= 1) {
    marginRequired = size.div(leverage).mul(dec(1).plus(TRIGGER_MARGIN_BUFFER));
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
    const bps = isIntegerString(d.moveBps) ? Number(d.moveBps) : NaN;
    if (!Number.isInteger(bps) || bps < L.moveBps.min || bps > L.moveBps.max) {
      errors.moveBps = `Between ${L.moveBps.min} and ${L.moveBps.max} bps`;
    }
    const win = isIntegerString(d.windowMs) ? Number(d.windowMs) : NaN;
    if (!Number.isInteger(win) || win < L.moveWindowMs.min || win > L.moveWindowMs.max) {
      errors.windowMs = `Between ${L.moveWindowMs.min} and ${L.moveWindowMs.max} ms`;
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
      : { type: "price_move", moveBps: Number(d.moveBps), windowMs: Number(d.windowMs), direction: d.moveDirection };

  return {
    accountAddress,
    asset: d.asset,
    isLong: d.isLong,
    sizeUsdc: toApiDecimal(d.sizeUsdc),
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
