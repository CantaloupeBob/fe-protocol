import { describe, expect, it } from "vitest";
import { dec } from "@/lib/decimal";
import { planCoreMargin } from "./activation";

describe("planCoreMargin (1 USDC Core activation fee)", () => {
  it("charges the fee on the first bridge and lands in spot", () => {
    const p = planCoreMargin(dec("100"), false);
    expect(p.fee.toFixed()).toBe("1");
    expect(p.net.toFixed()).toBe("99");
    expect(p.lands).toBe("spot");
    expect(p.error).toBeNull();
  });

  it("charges nothing once the Core account exists and goes straight to perp", () => {
    const p = planCoreMargin(dec("100"), true);
    expect(p.fee.toFixed()).toBe("0");
    expect(p.net.toFixed()).toBe("100");
    expect(p.lands).toBe("perp");
  });

  it("rejects a first bridge that the fee would swallow", () => {
    expect(planCoreMargin(dec("1"), false).error).not.toBeNull();
    expect(planCoreMargin(dec("0.5"), false).error).not.toBeNull();
    expect(planCoreMargin(dec("1.000001"), false).error).toBeNull();
  });

  it("is a no-op for zero", () => {
    const p = planCoreMargin(dec("0"), false);
    expect(p.error).toBeNull();
    expect(p.net.toFixed()).toBe("0");
  });
});
