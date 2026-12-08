import { describe, expect, it } from "vitest";
import { dec } from "@/lib/decimal";
import { deriveFundsStage, hasLanded, moveOptions, type FundsSnapshot } from "./funds";

const snap = (over: Partial<FundsSnapshot> = {}): FundsSnapshot => ({
  walletUsdc: dec("0"),
  accountEvmUsdc: dec("0"),
  coreActive: true,
  coreSpot: dec("0"),
  corePerp: dec("0"),
  perpFree: dec("0"),
  perpMarginUsed: dec("0"),
  openPositions: 0,
  openOrders: 0,
  agent: "none",
  inLiquidation: false,
  debtUsd: dec("0"),
  totalCollateralUsd: dec("0"),
  ltv: dec("0.75"),
  usdcPrice: dec("1"),
  ...over,
});

describe("deriveFundsStage", () => {
  it("says the account isn't activated before the first bridge", () => {
    expect(deriveFundsStage(snap({ coreActive: false })).stage).toBe("not_activated");
  });

  it("explains that spot funds need an approved agent", () => {
    expect(deriveFundsStage(snap({ coreSpot: dec("99") })).stage).toBe("spot_needs_agent");
  });

  it("expects the backend to move spot funds once the agent is approved", () => {
    expect(deriveFundsStage(snap({ coreSpot: dec("99"), agent: "approved" })).stage).toBe("spot_awaiting_transfer");
  });

  it("recognises funds on perp, including when they're all locked in positions", () => {
    expect(deriveFundsStage(snap({ corePerp: dec("50") })).stage).toBe("in_perp");
    expect(deriveFundsStage(snap({ openPositions: 1 })).stage).toBe("in_perp");
  });

  it("recognises an empty Core account", () => {
    expect(deriveFundsStage(snap()).stage).toBe("core_empty");
  });
});

describe("moveOptions", () => {
  const byKind = (s: FundsSnapshot) => Object.fromEntries(moveOptions(s).map((o) => [o.kind, o]));

  it("offers no wallet bridge before Core exists, and a plain perp deposit after", () => {
    const before = byKind(snap({ coreActive: false, walletUsdc: dec("5") }));
    expect(before.depositToSpot).toBeUndefined();
    expect(before.depositToPerp).toBeUndefined();
    expect(byKind(snap({ walletUsdc: dec("5"), agent: "approved" })).depositToPerp?.enabled).toBe(true);
  });

  it("gates Core moves behind an approved agent", () => {
    const o = byKind(snap({ walletUsdc: dec("5"), perpFree: dec("5"), coreSpot: dec("5") }));
    for (const k of ["depositToPerp", "perpToSpot", "spotToEvm"] as const) {
      expect(o[k]?.enabled).toBe(false);
      expect(o[k]?.disabledReason).toMatch(/Enable trading/);
    }
  });

  it("only lets free perp balance move to spot", () => {
    const locked = byKind(snap({ agent: "approved", corePerp: dec("100"), perpFree: dec("0"), perpMarginUsed: dec("100"), openPositions: 1 }));
    expect(locked.perpToSpot?.enabled).toBe(false);
    expect(locked.perpToSpot?.disabledReason).toMatch(/Close them/);
    expect(byKind(snap({ agent: "approved", corePerp: dec("100"), perpFree: dec("40") })).perpToSpot?.max.toFixed()).toBe("40");
  });

  it("caps spot -> EVM so an open loan stays within LTV", () => {
    // collateral $10,000, debt $6,000 at 75% LTV => needs $8,000 => only $2,000 can leave
    const s = snap({ agent: "approved", coreSpot: dec("5000"), debtUsd: dec("6000"), totalCollateralUsd: dec("10000") });
    expect(byKind(s).spotToEvm?.max.toFixed()).toBe("2000");
  });

  it("keeps 0.2 USDC in Core spot when bridging back", () => {
    const s = snap({ agent: "approved", coreSpot: dec("100") });
    expect(byKind(s).spotToEvm?.max.toFixed()).toBe("99.8");
    expect(byKind(snap({ agent: "approved", coreSpot: dec("0.2") })).spotToEvm?.enabled).toBe(false);
  });

  it("blocks withdrawing Account USDC during liquidation", () => {
    expect(byKind(snap({ accountEvmUsdc: dec("5"), inLiquidation: true })).evmToWallet?.enabled).toBe(false);
    expect(byKind(snap({ accountEvmUsdc: dec("5") })).evmToWallet?.enabled).toBe(true);
  });
});

describe("hasLanded", () => {
  const base = {
    walletUsdc: dec("10"),
    accountEvmUsdc: dec("0"),
    coreActive: false,
    coreSpot: dec("0"),
    corePerp: dec("0"),
  };

  it("detects each hop in the balance it should appear in", () => {
    expect(hasLanded("depositToSpot", base, { ...base, coreSpot: dec("9") })).toBe(true);
    expect(hasLanded("depositToSpot", base, { ...base, coreActive: true })).toBe(true);
    expect(hasLanded("depositToSpot", base, base)).toBe(false);
    expect(hasLanded("depositToPerp", base, { ...base, corePerp: dec("5") })).toBe(true);
    expect(hasLanded("perpToSpot", base, { ...base, coreSpot: dec("5") })).toBe(true);
    expect(hasLanded("spotToEvm", base, { ...base, accountEvmUsdc: dec("5") })).toBe(true);
    expect(hasLanded("evmToWallet", base, { ...base, walletUsdc: dec("15") })).toBe(true);
  });

  it("does not treat the money leaving its origin as arriving", () => {
    expect(hasLanded("spotToEvm", base, { ...base, coreSpot: dec("-5") })).toBe(false);
  });
});
