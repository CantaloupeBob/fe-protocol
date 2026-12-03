import { CORE_ACTIVATION_FEE_USDC } from "@/config/constants";
import { dec, max, ZERO, type Dec } from "@/lib/decimal";

const FEE = dec(CORE_ACTIVATION_FEE_USDC);

export interface CoreMarginPlan {
  /** What leaves the user's loan / wallet. */
  gross: Dec;
  /** Charged by Hyperliquid Core the first time funds reach the account. */
  fee: Dec;
  /** What ends up on Core. */
  net: Dec;
  /** Funds land in spot (needs an approved agent to be moved to perp) rather than directly in perp. */
  lands: "spot" | "perp";
  /** Set when this can't work. */
  error: string | null;
}

/**
 * First bridge to a Core account that doesn't exist yet: `Account.borrow` / `depositHlCoreMargin(toPerp=false)` send
 * the USDC to Core *spot*, and Hyperliquid takes a 1 USDC activation fee out of it. Once the account exists,
 * `borrow` bridges straight to perp with no fee. A bridge of the fee or less would just be eaten by the fee.
 */
export function planCoreMargin(gross: Dec, coreActive: boolean): CoreMarginPlan {
  if (gross.lte(0)) return { gross, fee: ZERO, net: ZERO, lands: coreActive ? "perp" : "spot", error: null };
  if (coreActive) return { gross, fee: ZERO, net: gross, lands: "perp", error: null };
  if (gross.lte(FEE)) {
    return {
      gross,
      fee: FEE,
      net: ZERO,
      lands: "spot",
      error: `The first bridge to Hyperliquid costs ${FEE.toFixed()} USDC to activate the account. Bridge more than that.`,
    };
  }
  return { gross, fee: FEE, net: max(gross.minus(FEE), ZERO), lands: "spot", error: null };
}
