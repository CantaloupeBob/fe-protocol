import type { CommandRequest } from "@/services/api/resources";
import { parseAmountInput, toApiDecimal, type Dec } from "@/lib/decimal";
import { toCreateTriggerBody, validateTradeFields, type TradeDraft, type TriggerContext, type TriggerField } from "./trigger";

export const emptyOpenDraft = (asset = "BTC"): TradeDraft => ({
  asset,
  isLong: true,
  sizeUsdc: "",
  leverage: "5",
  marginMode: "cross",
  reduceOnly: false,
  maxSlippageBps: "100",
  takeProfitPct: "",
  stopLossPct: "",
});

export interface OpenNowValidation {
  errors: Partial<Record<TriggerField, string>>;
  warnings: string[];
  /** Blocking: the backend refuses an immediate order without the margin, so don't send it. */
  blocking: string[];
  marginRequired: Dec | null;
  valid: boolean;
}

/** Immediate market order: the trade fields, and free margin must already be there (nothing arrives later). */
export function validateOpenNow(d: TradeDraft, ctx: TriggerContext): OpenNowValidation {
  const t = validateTradeFields({ ...d, reduceOnly: false }, ctx);
  const blocking: string[] = [];
  if (t.marginShort && t.marginRequired) {
    blocking.push(
      `Not enough free margin: about ${t.marginRequired.toDecimalPlaces(2, 0).toFixed()} USDC needed, ${ctx.perpFree.toDecimalPlaces(2).toFixed()} free in perp.`,
    );
  }
  return {
    errors: t.errors,
    warnings: t.warnings,
    blocking,
    marginRequired: t.marginRequired,
    valid: Object.keys(t.errors).length === 0 && blocking.length === 0,
  };
}

/** Only call with a draft that passed `validateOpenNow`. */
export function toOpenRequest(d: TradeDraft): Extract<CommandRequest, { type: "open_position" }> {
  // Reuse the trigger body builder so numbers and decimals are formatted identically.
  const body = toCreateTriggerBody(
    { ...d, sizeBase: "", sizeMode: "usdc", reduceOnly: false, expiresAt: "", conditionType: "price", triggerPrice: "1", priceDirection: "above", movePct: "0.01", windowSec: "1", moveDirection: "down" },
    "0x0000000000000000000000000000000000000000",
  );
  return {
    type: "open_position",
    asset: body.asset,
    isLong: body.isLong,
    sizeUsdc: body.sizeUsdc!,
    leverage: body.leverage,
    marginMode: body.marginMode,
    maxSlippageBps: body.maxSlippageBps,
    takeProfitPct: body.takeProfitPct,
    stopLossPct: body.stopLossPct,
  };
}

export function closeRequest(asset: string, percent: number): Extract<CommandRequest, { type: "close_position" }> {
  return { type: "close_position", asset, percent, maxSlippageBps: 100, cancelOrders: true };
}

export function transferRequest(
  direction: "spot_to_perp" | "perp_to_spot",
  amount: Dec,
): Extract<CommandRequest, { type: "transfer" }> {
  return { type: "transfer", direction, amountUsdc: toApiDecimal(amount) };
}

/** Validation for an agent-signed transfer between the Account's own spot and perp balances. */
export function validateTransfer(text: string, max: Dec): { amount: Dec | null; error: string | null } {
  if (text === "") return { amount: null, error: null };
  const amount = parseAmountInput(text);
  if (!amount || amount.lte(0)) return { amount: null, error: "Enter an amount" };
  if (amount.decimalPlaces() > 6) return { amount, error: "USDC has 6 decimals" };
  if (amount.gt(max)) return { amount, error: `At most ${max.toDecimalPlaces(6).toFixed()} USDC` };
  return { amount, error: null };
}
