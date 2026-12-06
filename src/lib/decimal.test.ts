import { describe, expect, it } from "vitest";
import { D, dec, fmt, fmtApr, fromUnits, parseAmountInput, sanitizeNumeric, toApiDecimal, toUnits } from "./decimal";

describe("decimal helpers", () => {
  it("converts on-chain units without floating point error", () => {
    expect(fromUnits(1_500_000n, 6).toFixed()).toBe("1.5");
    expect(fromUnits(1n, 8).toFixed()).toBe("0.00000001");
    // 0.1 + 0.2 style trap
    expect(dec("0.1").plus("0.2").toFixed()).toBe("0.3");
    expect(toUnits("0.1", 6)).toBe(100_000n);
    expect(toUnits("123456789.123456", 6)).toBe(123_456_789_123_456n);
  });

  it("truncates instead of rounding up when converting to units", () => {
    expect(toUnits("1.9999999", 6)).toBe(1_999_999n);
  });

  it("rejects negative amounts", () => {
    expect(() => toUnits("-1", 6)).toThrow();
  });

  it("handles ray precision", () => {
    expect(fromUnits(4n * 10n ** 25n, 27).toFixed()).toBe("0.04");
  });

  it("parses amount input", () => {
    expect(parseAmountInput("")).toBeNull();
    expect(parseAmountInput(".")).toBeNull();
    expect(parseAmountInput("1e5")).toBeNull();
    expect(parseAmountInput("-1")).toBeNull();
    expect(parseAmountInput("1.")?.toFixed()).toBe("1");
    expect(parseAmountInput(".5")?.toFixed()).toBe("0.5");
  });

  it("formats with truncation and grouping", () => {
    expect(fmt(dec("1234567.899"), 2)).toBe("1,234,567.89");
    expect(fmt(dec("0.000001"), 2)).toBe("0");
    expect(fmt(null)).toBe("-");
  });

  it("never emits exponent notation for the API", () => {
    expect(toApiDecimal(new D("0.000000000001"))).toBe("0.000000000001");
    expect(toApiDecimal("1.1234567890129")).toBe("1.123456789012");
    expect(toApiDecimal("100000000000000000000")).toBe("100000000000000000000");
  });

  it("formats tiny non-zero rates instead of showing 0%", () => {
    expect(fmtApr(dec("0"))).toBe("0%");
    expect(fmtApr(dec("0.00001"))).toBe("<0.01%");
    expect(fmtApr(dec("0.05"))).toBe("5%");
  });
});

describe("sanitizeNumeric", () => {
  it("drops letters and extra points but keeps decimals", () => {
    expect(sanitizeNumeric("12a3.4.5e")).toBe("123.45");
    expect(sanitizeNumeric("1,5")).toBe("1.5");
    expect(sanitizeNumeric("1,000.5")).toBe("1000.5");
    expect(sanitizeNumeric("-abc")).toBe("");
  });
});
