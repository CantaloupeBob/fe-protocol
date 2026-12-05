import { describe, expect, it } from "vitest";
import { dec } from "@/lib/decimal";
import { checkBorrow, checkRepay, planDepositBorrow, planRepayWithdraw } from "./borrow";
import { market, position } from "./fixtures";

const ctx = (over = {}) => ({
  position: position(),
  market: market(),
  walletBtc: dec("1"),
  coreActive: false,
  ...over,
});

describe("checkBorrow", () => {
  it("allows borrowing up to LTV of the collateral being deposited", () => {
    // 0.1 BTC * $100k = $10k; 75% => $7,500
    const ok = checkBorrow({ depositCol: dec("0.1"), borrow: dec("7500"), margin: dec("0") }, ctx());
    expect(ok.errors).toEqual([]);
    expect(ok.maxBorrow.toFixed()).toBe("7500");

    const over = checkBorrow({ depositCol: dec("0.1"), borrow: dec("7500.01"), margin: dec("0") }, ctx());
    expect(over.canSubmit).toBe(false);
  });

  it("applies the activation fee to a first margin bridge and warns that it lands in spot", () => {
    const r = checkBorrow({ depositCol: dec("0.1"), borrow: dec("1000"), margin: dec("500") }, ctx());
    expect(r.core.fee.toFixed()).toBe("1");
    expect(r.core.net.toFixed()).toBe("499");
    expect(r.core.lands).toBe("spot");
    expect(r.walletReceives.toFixed()).toBe("500");
    expect(r.warnings.join(" ")).toMatch(/activation fee/);
  });

  it("blocks a first margin bridge that the fee would swallow", () => {
    const r = checkBorrow({ depositCol: dec("0.1"), borrow: dec("100"), margin: dec("1") }, ctx());
    expect(r.canSubmit).toBe(false);
  });

  it("requires at least 10 USDC of margin, or none", () => {
    const run = (margin: string) => checkBorrow({ depositCol: dec("0.1"), borrow: dec("1000"), margin: dec(margin) }, ctx({ coreActive: true }));
    expect(run("9.99").canSubmit).toBe(false);
    expect(run("10").canSubmit).toBe(true);
    expect(run("0").canSubmit).toBe(true);
  });

  it("sends margin straight to perp once Core is active, with no fee", () => {
    const r = checkBorrow({ depositCol: dec("0.1"), borrow: dec("1000"), margin: dec("500") }, ctx({ coreActive: true }));
    expect(r.core.fee.toFixed()).toBe("0");
    expect(r.core.lands).toBe("perp");
    expect(r.canSubmit).toBe(true);
  });

  it("rejects margin larger than the borrow, and borrowing more than the pool has", () => {
    expect(checkBorrow({ depositCol: dec("0.1"), borrow: dec("100"), margin: dec("200") }, ctx()).canSubmit).toBe(false);
    const thin = checkBorrow(
      { depositCol: dec("1"), borrow: dec("1000"), margin: dec("0") },
      ctx({ market: market({ available: dec("500") }) }),
    );
    expect(thin.errors.join(" ")).toMatch(/idle USDC/);
  });

  it("counts existing debt against the borrow limit", () => {
    const p = position({
      colAmount: dec("0.1"),
      colValueUsd: dec("10000"),
      totalCollateralUsd: dec("10000"),
      debt: dec("7000"),
      debtUsd: dec("7000"),
    });
    const r = checkBorrow({ depositCol: dec("0"), borrow: dec("600"), margin: dec("0") }, ctx({ position: p }));
    expect(r.maxBorrow.toFixed()).toBe("500");
    expect(r.canSubmit).toBe(false);
  });

  it("refuses everything while in liquidation", () => {
    const r = checkBorrow(
      { depositCol: dec("0.1"), borrow: dec("1"), margin: dec("0") },
      ctx({ position: position({ inLiquidation: true }) }),
    );
    expect(r.canSubmit).toBe(false);
  });

  it("requires the wallet to hold the collateral", () => {
    const r = checkBorrow({ depositCol: dec("2"), borrow: dec("0"), margin: dec("0") }, ctx());
    expect(r.errors.join(" ")).toMatch(/Not enough mBTC/);
  });
});

describe("checkRepay", () => {
  const indebted = position({
    colAmount: dec("0.1"),
    colValueUsd: dec("10000"),
    totalCollateralUsd: dec("10000"),
    debt: dec("5000"),
    debtUsd: dec("5000"),
  });

  it("caps collateral withdrawal so the remaining debt stays within LTV", () => {
    // After repaying 2,500 debt is 2,500 => needs $3,333.33 collateral => can take back 0.0666... BTC
    const r = checkRepay({ repay: dec("2500"), withdrawCol: dec("0") }, { position: indebted, market: market(), walletUsdc: dec("5000") });
    expect(r.maxWithdraw.toDecimalPlaces(6).toFixed()).toBe("0.066666");
    const tooMuch = checkRepay({ repay: dec("2500"), withdrawCol: dec("0.07") }, { position: indebted, market: market(), walletUsdc: dec("5000") });
    expect(tooMuch.canSubmit).toBe(false);
  });

  it("allows taking everything back after repaying in full", () => {
    const r = checkRepay({ repay: "max", withdrawCol: dec("0.1") }, { position: indebted, market: market(), walletUsdc: dec("5000") });
    expect(r.canSubmit).toBe(true);
    expect(r.repayAmount.toFixed()).toBe("5000");
  });

  it("points at the Funds panel when the wallet is short", () => {
    const r = checkRepay({ repay: "max", withdrawCol: dec("0") }, { position: indebted, market: market(), walletUsdc: dec("10") });
    expect(r.errors.join(" ")).toMatch(/bring them back/);
  });
});

describe("transaction plans", () => {
  const base = {
    account: "0x00000000000000000000000000000000000000a1",
    usdc: "0x00000000000000000000000000000000000000b1",
    btc: "0x00000000000000000000000000000000000000c1",
    creditor: "0x00000000000000000000000000000000000000d1",
  } as const;

  it("approves collateral only when the allowance is short, then depositBorrow", () => {
    const draft = { depositCol: dec("0.1"), borrow: dec("100"), margin: dec("10") };
    const needs = planDepositBorrow(base, draft, 0n);
    expect(needs.map((s) => s.id)).toEqual(["approve-btc", "deposit-borrow"]);
    expect(needs[1]!.call.args).toEqual([base.btc, base.usdc, 10_000_000n, 100_000_000n, 10_000_000n]);
    expect(planDepositBorrow(base, draft, 10_000_000n).map((s) => s.id)).toEqual(["deposit-borrow"]);
  });

  it("uses the narrower call when only one side is present", () => {
    expect(planDepositBorrow(base, { depositCol: dec("0.1"), borrow: dec("0"), margin: dec("0") }, 10n ** 9n).map((s) => s.id)).toEqual(["deposit-col"]);
    expect(planDepositBorrow(base, { depositCol: dec("0"), borrow: dec("5"), margin: dec("0") }, 0n).map((s) => s.id)).toEqual(["borrow"]);
  });

  it("repays max with an allowance buffer for interest accruing before the tx lands", () => {
    const steps = planRepayWithdraw(base, { repay: "max", withdrawCol: dec("0") }, 5_000_000_000n, 0n);
    expect(steps.map((s) => s.id)).toEqual(["approve-usdc", "repay"]);
    const approved = steps[0]!.call.args![1] as bigint;
    expect(approved).toBeGreaterThan(5_000_000_000n);
    expect(steps[1]!.call.args![1]).toBe(2n ** 256n - 1n);
  });
});
