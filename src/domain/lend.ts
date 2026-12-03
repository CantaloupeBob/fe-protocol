import type { Address } from "viem";
import { creditorAbi, erc20Abi } from "@/abi";
import { USDC_DECIMALS } from "@/config/constants";
import { toUnits, type Dec } from "@/lib/decimal";
import type { TxStep } from "@/services/chain/tx";

/** Approve the pool for exactly the amount if the allowance is short, then ERC-4626 `deposit`. */
export function planDeposit(
  p: { usdc: Address; creditor: Address; user: Address },
  amount: Dec,
  allowance: bigint,
): TxStep[] {
  const assets = toUnits(amount, USDC_DECIMALS);
  const steps: TxStep[] = [];
  if (allowance < assets) {
    steps.push({
      id: "approve-usdc",
      label: "Approve USDC for the pool",
      call: { address: p.usdc, abi: erc20Abi, functionName: "approve", args: [p.creditor, assets] },
    });
  }
  steps.push({
    id: "deposit",
    label: "Deposit USDC",
    call: { address: p.creditor, abi: creditorAbi, functionName: "deposit", args: [assets, p.user] },
  });
  return steps;
}

export function planWithdraw(p: { creditor: Address; user: Address }, amount: Dec): TxStep[] {
  const assets = toUnits(amount, USDC_DECIMALS);
  return [
    {
      id: "withdraw",
      label: "Withdraw USDC",
      call: { address: p.creditor, abi: creditorAbi, functionName: "withdraw", args: [assets, p.user, p.user] },
    },
  ];
}
