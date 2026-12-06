import { maxUint256, type Address } from "viem";
import { accountAbi, erc20Abi } from "@/abi";
import { BTC_DECIMALS, MIN_MARGIN_USDC, USDC_DECIMALS } from "@/config/constants";
import { dec, max, min, toUnits, ZERO, type Dec } from "@/lib/decimal";
import type { TxStep } from "@/services/chain/tx";
import { planCoreMargin, type CoreMarginPlan } from "./activation";
import type { MarketView } from "./market";
import type { PositionView } from "./position";

export interface BorrowDraft {
  /** Whole BTC to pledge in the same transaction (0 = none). */
  depositCol: Dec;
  /** Whole USDC to borrow (0 = none). */
  borrow: Dec;
  /** Part of `borrow` bridged to Hyperliquid Core instead of sent to the wallet. */
  margin: Dec;
}

export interface BorrowContext {
  position: PositionView;
  market: MarketView;
  walletBtc: Dec;
  coreActive: boolean;
}

export interface BorrowCheck {
  errors: string[];
  warnings: string[];
  core: CoreMarginPlan;
  /** USDC that goes to the owner's wallet. */
  walletReceives: Dec;
  /** Largest `borrow` allowed with this `depositCol`. */
  maxBorrow: Dec;
  projected: {
    colAmount: Dec;
    debt: Dec;
    healthFactor: Dec | null;
    ltv: Dec | null;
    liquidationPrice: Dec | null;
  };
  canSubmit: boolean;
}

export function checkBorrow(draft: BorrowDraft, ctx: BorrowContext): BorrowCheck {
  const { position: p, market: m } = ctx;
  const errors: string[] = [];
  const warnings: string[] = [];

  const hasDeposit = draft.depositCol.gt(0);
  const hasBorrow = draft.borrow.gt(0);
  const core = planCoreMargin(draft.margin, ctx.coreActive);
  const walletReceives = max(draft.borrow.minus(draft.margin), ZERO);

  const colAfter = p.colAmount.plus(draft.depositCol);
  const colValueAfter = p.colPrice ? colAfter.mul(p.colPrice) : ZERO;
  // The Creditor values collateral BEFORE the new margin reaches Core, so the margin doesn't count for this borrow.
  const totalAfter = max(colValueAfter.plus(p.coreNetUsd), ZERO);
  const maxDebtUsd = totalAfter.mul(m.ltv);
  const maxByLtv = max(maxDebtUsd.minus(p.debtUsd), ZERO).div(p.usdcPrice);
  const borrowCapRoom = m.borrowCap ? max(m.borrowCap.minus(m.totalBorrowed), ZERO) : null;
  const maxBorrow = [m.available, borrowCapRoom].reduce<Dec>(
    (acc, v) => (v ? min(acc, v) : acc),
    maxByLtv,
  );

  if (!hasDeposit && !hasBorrow) errors.push("Enter collateral to deposit and/or an amount to borrow.");
  if (p.inLiquidation) errors.push("This account is being liquidated.");
  if (!p.colPrice) errors.push("Collateral price is unavailable right now.");
  if (draft.depositCol.decimalPlaces() > BTC_DECIMALS) errors.push(`BTC has ${BTC_DECIMALS} decimals.`);
  if (draft.borrow.decimalPlaces() > USDC_DECIMALS || draft.margin.decimalPlaces() > USDC_DECIMALS) {
    errors.push(`USDC has ${USDC_DECIMALS} decimals.`);
  }
  if (draft.depositCol.gt(ctx.walletBtc)) errors.push("Not enough WBTC in your wallet. Use the faucet.");
  if (draft.margin.gt(0) && draft.margin.lt(MIN_MARGIN_USDC)) errors.push(`The amount sent to Hyperliquid must be at least ${MIN_MARGIN_USDC} USDC (or 0 to skip it).`);
  if (draft.margin.gt(draft.borrow)) errors.push("The part sent to Hyperliquid can't exceed the amount borrowed.");
  if (hasBorrow) {
    if (draft.borrow.gt(m.available)) errors.push("The pool doesn't have that much idle USDC to lend.");
    else if (borrowCapRoom && draft.borrow.gt(borrowCapRoom)) errors.push("The pool's borrow cap would be exceeded.");
    else if (draft.borrow.gt(maxByLtv)) {
      errors.push(`Too much: with this collateral you can borrow at most ${maxByLtv.toDecimalPlaces(2).toFixed()} USDC (LTV ${m.ltv.mul(100).toFixed(0)}%).`);
    }
  }

  if (hasBorrow && draft.margin.gt(0) && core.error) errors.push(core.error);
  if (hasBorrow && draft.margin.gt(0) && !core.error) {
    if (core.lands === "spot") {
      warnings.push(
        `Your Hyperliquid account isn't activated yet. ${core.fee.toFixed()} USDC activation fee is taken from this first bridge, so ${core.net.toFixed()} USDC arrives in Core spot. Enable trading (approve an agent) next so it can be moved to your perp balance.`,
      );
    } else {
      warnings.push(`${core.net.toFixed()} USDC goes straight to your Hyperliquid perp balance.`);
    }
  }
  if (hasBorrow && draft.margin.isZero() && !ctx.coreActive) {
    warnings.push(
      "Nothing is bridged to Hyperliquid, so trading stays disabled until you bridge funds (first bridge costs a 1 USDC activation fee).",
    );
  }

  // After the transaction: margin that reached Core (net of any fee) counts towards collateral.
  const debtAfter = p.debt.plus(draft.borrow);
  const debtAfterUsd = debtAfter.mul(p.usdcPrice);
  const totalAfterWithMargin = max(totalAfter.plus(core.net), ZERO);
  const hasDebtAfter = debtAfterUsd.gt(0);

  return {
    errors,
    warnings,
    core,
    walletReceives,
    maxBorrow,
    projected: {
      colAmount: colAfter,
      debt: debtAfter,
      healthFactor: hasDebtAfter ? totalAfterWithMargin.mul(m.liquidationThreshold).div(debtAfterUsd) : null,
      ltv: hasDebtAfter && totalAfterWithMargin.gt(0) ? debtAfterUsd.div(totalAfterWithMargin) : null,
      liquidationPrice:
        hasDebtAfter && colAfter.gt(0) && m.liquidationThreshold.gt(0)
          ? max(debtAfterUsd.div(m.liquidationThreshold).minus(p.coreNetUsd).minus(core.net), ZERO).div(colAfter)
          : null,
    },
    canSubmit: errors.length === 0,
  };
}

export interface RepayDraft {
  /** Whole USDC, or "max" for the full debt including interest accrued up to the block it lands in. */
  repay: Dec | "max" | null;
  /** Whole BTC to take back (0 = none). */
  withdrawCol: Dec;
}

export interface RepayContext {
  position: PositionView;
  market: MarketView;
  walletUsdc: Dec;
}

export interface RepayCheck {
  errors: string[];
  warnings: string[];
  /** The USDC that will be pulled from the wallet (current debt for "max"). */
  repayAmount: Dec;
  /** Largest BTC withdrawable after this repayment while staying within LTV. */
  maxWithdraw: Dec;
  canSubmit: boolean;
}

/** Margin of safety on the allowance for "repay max": interest keeps accruing until the tx lands. */
const MAX_REPAY_ALLOWANCE_BUFFER = dec("1.001");

export function checkRepay(draft: RepayDraft, ctx: RepayContext): RepayCheck {
  const { position: p, market: m } = ctx;
  const errors: string[] = [];
  const warnings: string[] = [];

  const repayAmount = draft.repay === "max" ? p.debt : (draft.repay ?? ZERO);
  const hasRepay = repayAmount.gt(0);
  const hasWithdraw = draft.withdrawCol.gt(0);
  const debtAfter = max(p.debt.minus(repayAmount), ZERO);
  const debtAfterUsd = debtAfter.mul(p.usdcPrice);

  // Largest withdrawal that keeps debtAfter within LTV (the contract applies the same rule in withdrawCol).
  const requiredTotal = m.ltv.gt(0) ? debtAfterUsd.div(m.ltv) : ZERO;
  const spareUsd = max(p.totalCollateralUsd.minus(requiredTotal), ZERO);
  const maxWithdrawByLtv = p.colPrice && p.colPrice.gt(0) ? spareUsd.div(p.colPrice) : ZERO;
  const maxWithdraw = debtAfter.isZero() ? p.colAmount : min(p.colAmount, maxWithdrawByLtv);

  if (!hasRepay && !hasWithdraw) errors.push("Enter an amount to repay and/or collateral to withdraw.");
  if (p.inLiquidation) errors.push("This account is being liquidated.");
  if (repayAmount.gt(p.debt)) errors.push("That's more than you owe.");
  if (repayAmount.decimalPlaces() > USDC_DECIMALS) errors.push(`USDC has ${USDC_DECIMALS} decimals.`);
  if (hasRepay && repayAmount.gt(ctx.walletUsdc)) {
    errors.push(
      "Not enough USDC in your wallet. If your funds are on Hyperliquid, bring them back first (Funds panel).",
    );
  }
  if (draft.withdrawCol.gt(p.colAmount)) errors.push("More collateral than is pledged.");
  else if (hasWithdraw && draft.withdrawCol.gt(maxWithdraw)) {
    errors.push(`Withdrawing that much would exceed the max LTV. You can take back at most ${maxWithdraw.toDecimalPlaces(BTC_DECIMALS).toFixed()} BTC after this repayment.`);
  }
  if (draft.repay === "max") warnings.push("Repaying the full balance. Interest accrues until the transaction lands, so a few units of dust can remain.");

  return { errors, warnings, repayAmount, maxWithdraw, canSubmit: errors.length === 0 };
}

interface PlanBase {
  account: Address;
  usdc: Address;
  btc: Address;
  creditor: Address;
}

export function planDepositBorrow(
  base: PlanBase,
  draft: BorrowDraft,
  btcAllowance: bigint,
): TxStep[] {
  const col = toUnits(draft.depositCol, BTC_DECIMALS);
  const borrow = toUnits(draft.borrow, USDC_DECIMALS);
  const margin = toUnits(draft.margin, USDC_DECIMALS);
  const steps: TxStep[] = [];

  if (col > 0n && btcAllowance < col) {
    steps.push({
      id: "approve-btc",
      label: "Approve WBTC for your Account",
      call: { address: base.btc, abi: erc20Abi, functionName: "approve", args: [base.account, col] },
    });
  }

  const acct = { address: base.account, abi: accountAbi } as const;
  if (col > 0n && borrow > 0n) {
    steps.push({
      id: "deposit-borrow",
      label: "Deposit collateral and borrow",
      call: { ...acct, functionName: "depositBorrow", args: [base.btc, base.usdc, col, borrow, margin] },
    });
  } else if (col > 0n) {
    steps.push({
      id: "deposit-col",
      label: "Deposit collateral",
      call: { ...acct, functionName: "depositCol", args: [base.creditor, base.btc, col] },
    });
  } else if (borrow > 0n) {
    steps.push({
      id: "borrow",
      label: "Borrow",
      call: { ...acct, functionName: "borrow", args: [base.creditor, base.usdc, borrow, margin] },
    });
  }
  return steps;
}

export function planRepayWithdraw(
  base: PlanBase,
  draft: RepayDraft,
  debtRaw: bigint,
  usdcAllowance: bigint,
): TxStep[] {
  const isMax = draft.repay === "max";
  const repay = isMax ? debtRaw : draft.repay ? toUnits(draft.repay, USDC_DECIMALS) : 0n;
  const withdraw = toUnits(draft.withdrawCol, BTC_DECIMALS);
  const steps: TxStep[] = [];

  // For "max" the contract pulls the debt as of the block it lands in, so approve a little extra.
  const needed = isMax ? BigInt(dec(repay.toString()).mul(MAX_REPAY_ALLOWANCE_BUFFER).ceil().toFixed(0)) + 1n : repay;
  if (repay > 0n && usdcAllowance < needed) {
    steps.push({
      id: "approve-usdc",
      label: "Approve USDC for your Account",
      call: { address: base.usdc, abi: erc20Abi, functionName: "approve", args: [base.account, needed] },
    });
  }

  const acct = { address: base.account, abi: accountAbi } as const;
  const repayArg = isMax ? maxUint256 : repay;
  if (repay > 0n && withdraw > 0n) {
    steps.push({
      id: "repay-withdraw",
      label: "Repay and withdraw collateral",
      call: { ...acct, functionName: "repayWithdraw", args: [base.btc, base.usdc, withdraw, repayArg, 0n] },
    });
  } else if (repay > 0n) {
    steps.push({
      id: "repay",
      label: isMax ? "Repay in full" : "Repay",
      call: { ...acct, functionName: "repay", args: [base.usdc, repayArg] },
    });
  } else if (withdraw > 0n) {
    steps.push({
      id: "withdraw-col",
      label: "Withdraw collateral",
      call: { ...acct, functionName: "withdrawCol", args: [base.creditor, base.btc, withdraw] },
    });
  }
  return steps;
}

