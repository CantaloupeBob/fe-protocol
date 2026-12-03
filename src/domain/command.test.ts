import { describe, expect, it } from "vitest";
import { dec } from "@/lib/decimal";
import { closeRequest, emptyOpenDraft, toOpenRequest, transferRequest, validateOpenNow, validateTransfer } from "./command";
import type { TriggerContext } from "./trigger";

const ctx = (over: Partial<TriggerContext> = {}): TriggerContext => ({
  mid: dec("100000"),
  perpFree: dec("1000"),
  assetMaxLeverage: 40,
  now: Date.now(),
  ...over,
});

describe("validateOpenNow", () => {
  it("accepts a funded market order", () => {
    const v = validateOpenNow({ ...emptyOpenDraft(), sizeUsdc: "500" }, ctx());
    expect(v.valid).toBe(true);
    expect(v.marginRequired?.toFixed()).toBe("102");
  });

  it("blocks (not just warns) when free margin is short, because nothing can arrive before it runs", () => {
    const v = validateOpenNow({ ...emptyOpenDraft(), sizeUsdc: "50000" }, ctx({ perpFree: dec("10") }));
    expect(v.valid).toBe(false);
    expect(v.blocking[0]).toMatch(/Not enough free margin/);
  });

  it("applies the shared trade rules (min notional, leverage cap)", () => {
    expect(validateOpenNow({ ...emptyOpenDraft(), sizeUsdc: "5" }, ctx()).errors.sizeUsdc).toBeDefined();
    expect(validateOpenNow({ ...emptyOpenDraft(), sizeUsdc: "500", leverage: "50" }, ctx()).errors.leverage).toBeDefined();
  });
});

describe("command requests", () => {
  it("builds the exact open_position shape the API accepts", () => {
    const r = toOpenRequest({ ...emptyOpenDraft("ETH"), sizeUsdc: "250.5", takeProfitPct: "5", isLong: false });
    expect(r).toEqual({
      type: "open_position", asset: "ETH", isLong: false, sizeUsdc: "250.5", leverage: 5, marginMode: "cross",
      maxSlippageBps: 100, takeProfitPct: 5, stopLossPct: null,
    });
  });

  it("closes a percentage and cancels leftover orders", () => {
    expect(closeRequest("BTC", 50)).toEqual({ type: "close_position", asset: "BTC", percent: 50, maxSlippageBps: 100, cancelOrders: true });
  });

  it("transfers carry only a direction and an amount, never a destination", () => {
    expect(transferRequest("spot_to_perp", dec("12.5"))).toEqual({ type: "transfer", direction: "spot_to_perp", amountUsdc: "12.5" });
  });

  it("validates transfer amounts against the available balance", () => {
    expect(validateTransfer("", dec("10")).error).toBeNull();
    expect(validateTransfer("abc", dec("10")).error).toBeTruthy();
    expect(validateTransfer("11", dec("10")).error).toMatch(/At most 10/);
    expect(validateTransfer("0.0000001", dec("10")).error).toMatch(/6 decimals/);
    expect(validateTransfer("10", dec("10"))).toEqual({ amount: dec("10"), error: null });
  });
});
