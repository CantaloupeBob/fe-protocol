import { dec, fromUnits, max, min, ZERO, type Dec } from "@/lib/decimal";
import { USDC_DECIMALS } from "@/config/constants";
import type { AccountRaw, WalletRaw } from "@/services/chain/account";
import type { HlState } from "@/services/hl/info";
import type { MarketView } from "./market";
import type { PositionView } from "./position";

/** Left in Core spot whenever spot is bridged back to the Account. */
export const CORE_SPOT_RESERVE_USDC = dec("0.2");

/** Smaller than this is rounding noise, not a balance worth acting on. */
export const DUST = dec("0.01");

export type FundLocation = "wallet" | "account_evm" | "core_spot" | "core_perp";

/**
 * The five hops money can take. The contract only lets the *owner* do four of them; the fifth (Core spot -> perp)
 * is done by the Account's approved agent, which only the backend holds. That's why the backend automates it.
 */
export type MoveKind =
  | "depositToSpot" //  wallet -> Account -> Core spot   (first time: activates Core, 1 USDC fee)
  | "depositToPerp" //  wallet -> Account -> Core perp   (needs an activated Core account)
  | "perpToSpot" //     Core perp -> Core spot            (owner: Account.withdrawPerpToSpot)
  | "spotToEvm" //      Core spot -> Account (EVM)        (owner: Account.bridgeHlCoreToEvm)
  | "evmToWallet"; //   Account (EVM) -> owner wallet     (owner: Account.withdrawUsdc)

export interface FundsSnapshot {
  walletUsdc: Dec;
  accountEvmUsdc: Dec;
  coreActive: boolean;
  /** Available Core spot USDC (total - hold), from Hyperliquid. */
  coreSpot: Dec;
  /** Core perp account value, from Hyperliquid. */
  corePerp: Dec;
  /** Perp balance not backing positions/orders (what `withdrawPerpToSpot` accepts). */
  perpFree: Dec;
  perpMarginUsed: Dec;
  openPositions: number;
  openOrders: number;
  agent: "none" | "unapproved" | "approved";
  inLiquidation: boolean;
  debtUsd: Dec;
  totalCollateralUsd: Dec;
  ltv: Dec;
  usdcPrice: Dec;
}

export type FundsBaseline = Pick<
  FundsSnapshot,
  "walletUsdc" | "accountEvmUsdc" | "coreActive" | "coreSpot" | "corePerp"
>;

export function buildFundsSnapshot(p: {
  raw: AccountRaw;
  wallet: WalletRaw;
  hl: HlState | undefined;
  position: PositionView;
  market: MarketView;
  agent: "none" | "unapproved" | "approved";
}): FundsSnapshot {
  const { raw, wallet, hl, position, market } = p;
  return {
    walletUsdc: fromUnits(wallet.usdc, USDC_DECIMALS),
    accountEvmUsdc: fromUnits(raw.usdcOnAccount, USDC_DECIMALS),
    coreActive: raw.coreActive,
    coreSpot: hl?.spot.usdcAvailable ?? ZERO,
    corePerp: hl?.perp.accountValue ?? ZERO,
    perpFree:
      raw.freePerp !== null ? fromUnits(raw.freePerp, USDC_DECIMALS) : (hl?.perp.withdrawable ?? ZERO),
    perpMarginUsed: hl?.perp.marginUsed ?? ZERO,
    openPositions: hl?.perp.positions.length ?? 0,
    openOrders: hl?.openOrders ?? 0,
    agent: p.agent,
    inLiquidation: raw.inLiquidation,
    debtUsd: position.debtUsd,
    totalCollateralUsd: position.totalCollateralUsd,
    ltv: market.ltv,
    usdcPrice: position.usdcPrice,
  };
}

export interface FundsBucket {
  id: FundLocation;
  label: string;
  amount: Dec;
  note: string;
}

/** Every place the user's USDC can be, so nothing is ever "somewhere else". */
export function fundsBuckets(s: FundsSnapshot): FundsBucket[] {
  return [
    { id: "wallet", label: "Your wallet (HyperEVM)", amount: s.walletUsdc, note: "Yours to spend, lend or use to repay." },
    {
      id: "account_evm",
      label: "Account contract (HyperEVM)",
      amount: s.accountEvmUsdc,
      note: "USDC bridged back from Hyperliquid. Withdraw it to your wallet.",
    },
    {
      id: "core_spot",
      label: "Hyperliquid spot",
      amount: s.coreSpot,
      note: "Landing zone for bridges. Must move to perp before it can trade.",
    },
    {
      id: "core_perp",
      label: "Hyperliquid perp",
      amount: s.corePerp,
      note:
        s.perpMarginUsed.gt(0)
          ? `${s.perpMarginUsed.toDecimalPlaces(2, 0).toFixed()} USDC is locked as margin for positions/orders.`
          : "Trading balance. Triggers use this.",
    },
  ];
}

export type FundsStage =
  | "not_activated"
  | "spot_needs_agent"
  | "spot_awaiting_transfer"
  | "in_perp"
  | "core_empty";

export interface FundsStatus {
  stage: FundsStage;
  headline: string;
  detail: string;
}

export function deriveFundsStage(s: FundsSnapshot): FundsStatus {
  if (!s.coreActive) {
    return {
      stage: "not_activated",
      headline: "Hyperliquid account not activated",
      detail:
        "Nothing is on Hyperliquid yet. Borrowing with a margin amount bridges funds and activates the account (1 USDC activation fee, taken from the bridged amount); they land in spot.",
    };
  }
  if (s.coreSpot.gte(DUST)) {
    if (s.agent !== "approved") {
      return {
        stage: "spot_needs_agent",
        headline: "Funds are in Hyperliquid spot",
        detail:
          "They can't trade from spot. Enable trading (approve your agent) so the backend can move them to your perp balance automatically.",
      };
    }
    return {
      stage: "spot_awaiting_transfer",
      headline: "Funds are in Hyperliquid spot",
      detail:
        "Your agent is approved, so the backend moves bridged loan margin from spot to perp on its own (usually within a minute). Spot balances you moved here yourself are left alone; move those with \"Move between spot and perp\" below.",
    };
  }
  if (s.corePerp.gte(DUST) || s.openPositions > 0) {
    return { stage: "in_perp", headline: "Funds are in your perp balance", detail: "Ready for triggers and trading." };
  }
  return { stage: "core_empty", headline: "Nothing on Hyperliquid", detail: "Borrow with a margin portion or deposit USDC to trade." };
}

export interface MoveOption {
  kind: MoveKind;
  label: string;
  from: FundLocation;
  to: FundLocation;
  max: Dec;
  enabled: boolean;
  disabledReason?: string;
  notes: string[];
}

const NEEDS_AGENT = "Enable trading (approve an agent) first.";

export function moveOptions(s: FundsSnapshot): MoveOption[] {
  const out: MoveOption[] = [];
  const agentReady = s.agent === "approved";

  if (s.coreActive) {
    out.push({
      kind: "depositToPerp",
      label: "Deposit USDC to Hyperliquid perp",
      from: "wallet",
      to: "core_perp",
      max: s.walletUsdc,
      enabled: agentReady && s.walletUsdc.gt(0),
      disabledReason: !agentReady ? NEEDS_AGENT : s.walletUsdc.gt(0) ? undefined : "No USDC in your wallet.",
      notes: ["Goes straight to your perp balance, no activation fee."],
    });
  }

  out.push({
    kind: "perpToSpot",
    label: "Move perp to spot",
    from: "core_perp",
    to: "core_spot",
    max: s.perpFree,
    enabled: agentReady && s.coreActive && s.perpFree.gt(0),
    disabledReason: !agentReady
      ? NEEDS_AGENT
      : !s.coreActive
      ? "Hyperliquid account isn't activated."
      : s.perpFree.gt(0)
        ? undefined
        : s.openPositions > 0 || s.openOrders > 0
          ? "Everything is locked by open positions or orders. Close them first."
          : "Nothing free in perp.",
    notes: ["Only the part not backing positions or orders can move.", "Lands asynchronously (seconds)."],
  });

  // With debt, Core withdrawals must keep the loan within LTV (Creditor.validateCoreWithdrawal).
  const ltvCap = s.debtUsd.gt(0) && s.ltv.gt(0)
    ? max(s.totalCollateralUsd.minus(s.debtUsd.div(s.ltv)), ZERO).div(s.usdcPrice)
    : null;
  const bridgeable = max(s.coreSpot.minus(CORE_SPOT_RESERVE_USDC), ZERO);
  const spotMax = ltvCap ? min(bridgeable, ltvCap) : bridgeable;
  out.push({
    kind: "spotToEvm",
    label: "Bridge spot back to the Account (EVM)",
    from: "core_spot",
    to: "account_evm",
    max: spotMax,
    enabled: agentReady && spotMax.gt(0),
    disabledReason: !agentReady
      ? NEEDS_AGENT
      : spotMax.gt(0)
      ? undefined
      : ltvCap && bridgeable.gt(0)
        ? "Your loan needs this as collateral. Repay some debt first."
        : "Nothing in Hyperliquid spot beyond the amount kept in reserve.",
    notes: [
      `${CORE_SPOT_RESERVE_USDC.toFixed()} USDC always stays in your Hyperliquid spot balance.`,
      "Lands asynchronously (about a minute). Then withdraw it to your wallet.",
      ...(ltvCap ? [`With a loan open, the amount is capped so you stay within max LTV.`] : []),
    ],
  });

  out.push({
    kind: "evmToWallet",
    label: "Withdraw Account USDC to your wallet",
    from: "account_evm",
    to: "wallet",
    max: s.accountEvmUsdc,
    enabled: s.accountEvmUsdc.gt(0) && !s.inLiquidation,
    disabledReason: s.inLiquidation
      ? "Blocked while the account is being liquidated."
      : s.accountEvmUsdc.gt(0)
        ? undefined
        : "Nothing held by the Account contract.",
    notes: [],
  });

  return out;
}

const EPSILON = dec("0.000001");

/** Whether a movement of `kind` has become visible in the balances compared to before it was sent. */
export function hasLanded(kind: MoveKind, before: FundsBaseline, now: FundsBaseline): boolean {
  const up = (a: Dec, b: Dec) => a.minus(b).gte(EPSILON);
  switch (kind) {
    case "depositToSpot":
      return up(now.coreSpot, before.coreSpot) || (now.coreActive && !before.coreActive);
    case "depositToPerp":
      return up(now.corePerp, before.corePerp);
    case "perpToSpot":
      return up(now.coreSpot, before.coreSpot);
    case "spotToEvm":
      return up(now.accountEvmUsdc, before.accountEvmUsdc);
    case "evmToWallet":
      return up(now.walletUsdc, before.walletUsdc);
  }
}
