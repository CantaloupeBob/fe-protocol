import type { Address } from "viem";
import { accountAbi, erc20Abi } from "@/abi";
import { USDC_DECIMALS } from "@/config/constants";
import { toUnits, type Dec } from "@/lib/decimal";
import type { TxStep } from "@/services/chain/tx";
import type { MoveKind } from "./funds";

export const MOVE_LABELS: Record<MoveKind, string> = {
  depositToSpot: "Bridge USDC to Hyperliquid spot",
  depositToPerp: "Deposit USDC to Hyperliquid perp",
  perpToSpot: "Move perp balance to spot",
  spotToEvm: "Bridge spot back to the Account",
  evmToWallet: "Withdraw to your wallet",
};

/** The owner transactions behind each fund movement. Amounts are USDC with 6 decimals everywhere. */
export function planMove(
  kind: MoveKind,
  p: { account: Address; usdc: Address },
  amount: Dec,
  usdcAllowance: bigint,
): TxStep[] {
  const units = toUnits(amount, USDC_DECIMALS);
  const acct = { address: p.account, abi: accountAbi } as const;
  const steps: TxStep[] = [];

  switch (kind) {
    case "depositToSpot":
    case "depositToPerp":
      if (usdcAllowance < units) {
        steps.push({
          id: "approve-usdc",
          label: "Approve USDC for your Account",
          call: { address: p.usdc, abi: erc20Abi, functionName: "approve", args: [p.account, units] },
        });
      }
      steps.push({
        id: kind,
        label: MOVE_LABELS[kind],
        call: { ...acct, functionName: "depositHlCoreMargin", args: [units, kind === "depositToPerp"] },
      });
      break;
    case "perpToSpot":
      steps.push({
        id: kind,
        label: MOVE_LABELS[kind],
        call: { ...acct, functionName: "withdrawPerpToSpot", args: [units] },
      });
      break;
    case "spotToEvm":
      steps.push({
        id: kind,
        label: MOVE_LABELS[kind],
        call: { ...acct, functionName: "bridgeHlCoreToEvm", args: [units] },
      });
      break;
    case "evmToWallet":
      steps.push({
        id: kind,
        label: MOVE_LABELS[kind],
        call: { ...acct, functionName: "withdrawUsdc", args: [units] },
      });
      break;
  }
  return steps;
}
