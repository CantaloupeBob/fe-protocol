import { describe, expect, it } from "vitest";
import { dec } from "@/lib/decimal";
import { emptyTriggerDraft, toCreateTriggerBody, validateTriggerDraft, type TriggerContext, type TriggerDraft } from "./trigger";

const ctx = (over: Partial<TriggerContext> = {}): TriggerContext => ({
  mid: dec("100000"),
  perpFree: dec("1000"),
  assetMaxLeverage: 40,
  now: Date.parse("2026-01-01T00:00:00Z"),
  ...over,
});

const draft = (over: Partial<TriggerDraft> = {}): TriggerDraft => ({
  ...emptyTriggerDraft("BTC"),
  sizeUsdc: "500",
  triggerPrice: "105000",
  ...over,
});

describe("validateTriggerDraft", () => {
  it("accepts a sane price trigger", () => {
    const v = validateTriggerDraft(draft(), ctx());
    expect(v.errors).toEqual({});
    expect(v.valid).toBe(true);
    // 500 / 5x * 1.02
    expect(v.marginRequired?.toFixed()).toBe("102");
  });

  it("rejects orders under Hyperliquid's minimum notional (the backend would fail them)", () => {
    expect(validateTriggerDraft(draft({ sizeUsdc: "9.99" }), ctx()).errors.sizeUsdc).toBeDefined();
    expect(validateTriggerDraft(draft({ sizeUsdc: "10" }), ctx()).errors.sizeUsdc).toBeUndefined();
  });

  it("rejects a price level that is already reached (the API 400s it)", () => {
    expect(validateTriggerDraft(draft({ triggerPrice: "99000", priceDirection: "above" }), ctx()).errors.triggerPrice).toMatch(/fire immediately/);
    expect(validateTriggerDraft(draft({ triggerPrice: "101000", priceDirection: "below" }), ctx()).errors.triggerPrice).toBeDefined();
    expect(validateTriggerDraft(draft({ triggerPrice: "99000", priceDirection: "below" }), ctx()).errors.triggerPrice).toBeUndefined();
  });

  it("caps leverage by the asset's own limit", () => {
    expect(validateTriggerDraft(draft({ leverage: "50" }), ctx()).errors.leverage).toMatch(/at most 40x/);
    expect(validateTriggerDraft(draft({ leverage: "0" }), ctx()).errors.leverage).toBeDefined();
    expect(validateTriggerDraft(draft({ leverage: "2.5" }), ctx()).errors.leverage).toBeDefined();
  });

  it("warns (but allows) when free margin is short, since funds may arrive before it fires", () => {
    const v = validateTriggerDraft(draft({ sizeUsdc: "50000", leverage: "5" }), ctx({ perpFree: dec("100") }));
    expect(v.valid).toBe(true);
    expect(v.warnings.join(" ")).toMatch(/isn't retried/);
  });

  it("doesn't ask reduce-only triggers for margin", () => {
    const v = validateTriggerDraft(draft({ sizeUsdc: "50000", reduceOnly: true }), ctx({ perpFree: dec("0") }));
    expect(v.warnings.join(" ")).not.toMatch(/margin/);
  });

  it("validates price_move conditions against API bounds", () => {
    const base = draft({ conditionType: "price_move" });
    expect(validateTriggerDraft({ ...base, movePct: "0" }, ctx()).errors.movePct).toBeDefined();
    expect(validateTriggerDraft({ ...base, windowSec: "0.05" }, ctx()).errors.windowSec).toBeDefined();
    expect(validateTriggerDraft({ ...base, movePct: "0.5", windowSec: "1" }, ctx()).valid).toBe(true);
  });

  it("rejects an expiry in the past", () => {
    expect(validateTriggerDraft(draft({ expiresAt: "2025-12-31T00:00" }), ctx()).errors.expiresAt).toBeDefined();
    expect(validateTriggerDraft(draft({ expiresAt: "2026-02-01T00:00" }), ctx()).errors.expiresAt).toBeUndefined();
  });
});

describe("unit sizing", () => {
  it("sends sizeBase only and estimates margin from the mid", () => {
    const d = draft({ sizeMode: "units", sizeBase: "0.25", sizeUsdc: "" });
    const body = toCreateTriggerBody(d, "0x0000000000000000000000000000000000000001");
    expect(body.sizeBase).toBe("0.25");
    expect(body.sizeUsdc).toBeUndefined();
    const v = validateTriggerDraft(d, ctx({ mid: dec("100000") }));
    expect(v.errors.sizeBase).toBeUndefined();
    expect(v.marginRequired).not.toBeNull();
  });
});

describe("toCreateTriggerBody", () => {
  const account = "0x00000000000000000000000000000000000000a1" as const;

  it("builds the exact body shape api-protocol's strict schema accepts", () => {
    const body = toCreateTriggerBody(
      draft({ takeProfitPct: "5", stopLossPct: "2.5", triggerPrice: "105000.50", expiresAt: "2026-02-01T00:00" }),
      account,
    );
    expect(body).toMatchObject({
      accountAddress: account,
      asset: "BTC",
      isLong: false,
      sizeUsdc: "500",
      leverage: 5,
      marginMode: "cross",
      reduceOnly: false,
      maxSlippageBps: 100,
      takeProfitPct: 5,
      stopLossPct: 2.5,
      condition: { type: "price", triggerPrice: "105000.5", direction: "above" },
    });
    expect(Object.keys(body).sort()).toEqual(
      ["accountAddress", "asset", "condition", "expiresAt", "isLong", "leverage", "marginMode", "maxSlippageBps", "reduceOnly", "sizeUsdc", "stopLossPct", "takeProfitPct"],
    );
  });

  it("sends null for unset optional fields", () => {
    const body = toCreateTriggerBody(draft(), account);
    expect(body.takeProfitPct).toBeNull();
    expect(body.stopLossPct).toBeNull();
    expect(body.expiresAt).toBeNull();
  });
});
