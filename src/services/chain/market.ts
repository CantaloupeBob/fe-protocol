import type { Address } from "viem";
import { creditorAbi, erc20Abi, oracleAbi } from "@/abi";
import { publicClient } from "./client";
import type { ProtocolAddresses } from "./protocol";

export interface MarketRaw {
  totalAssets: bigint;
  totalDebt: bigint;
  availableAssets: bigint;
  /** Ray (1e27): debt / total assets. */
  utilization: bigint;
  /** Ray (1e27): annual borrow rate. */
  borrowRate: bigint;
  depositCap: bigint;
  borrowCap: bigint;
  /** Basis points. */
  ltv: bigint;
  liquidationThreshold: bigint;
  liquidationBonus: bigint;
  totalShares: bigint;
}

export async function readMarket(addrs: ProtocolAddresses): Promise<MarketRaw> {
  const pool = { address: addrs.creditor, abi: creditorAbi } as const;
  const [
    totalAssets,
    totalDebt,
    availableAssets,
    utilization,
    marketState,
    depositCap,
    borrowCap,
    ltv,
    liquidationThreshold,
    liquidationBonus,
    totalShares,
  ] = await Promise.all([
    publicClient.readContract({ ...pool, functionName: "totalAssets" }),
    publicClient.readContract({ ...pool, functionName: "totalDebt" }),
    publicClient.readContract({ ...pool, functionName: "availableAssets" }),
    publicClient.readContract({ ...pool, functionName: "utilization" }),
    publicClient.readContract({ ...pool, functionName: "marketState" }),
    publicClient.readContract({ ...pool, functionName: "depositCap" }),
    publicClient.readContract({ ...pool, functionName: "borrowCap" }),
    publicClient.readContract({ ...pool, functionName: "ltv" }),
    publicClient.readContract({ ...pool, functionName: "liquidationThreshold" }),
    publicClient.readContract({ ...pool, functionName: "liquidationBonus" }),
    publicClient.readContract({ ...pool, functionName: "totalSupply" }),
  ]);

  return {
    totalAssets,
    totalDebt,
    availableAssets,
    utilization,
    borrowRate: marketState[1],
    depositCap,
    borrowCap,
    ltv,
    liquidationThreshold,
    liquidationBonus,
    totalShares,
  };
}

export interface LenderRaw {
  shares: bigint;
  /** USDC the shares are worth right now. */
  assets: bigint;
  maxWithdraw: bigint;
  maxDeposit: bigint;
  usdcBalance: bigint;
  usdcAllowance: bigint;
}

export async function readLender(addrs: ProtocolAddresses, user: Address): Promise<LenderRaw> {
  const pool = { address: addrs.creditor, abi: creditorAbi } as const;
  const [shares, maxWithdraw, maxDeposit, usdcBalance, usdcAllowance] = await Promise.all([
    publicClient.readContract({ ...pool, functionName: "balanceOf", args: [user] }),
    publicClient.readContract({ ...pool, functionName: "maxWithdraw", args: [user] }),
    publicClient.readContract({ ...pool, functionName: "maxDeposit", args: [user] }),
    publicClient.readContract({ address: addrs.usdc, abi: erc20Abi, functionName: "balanceOf", args: [user] }),
    publicClient.readContract({
      address: addrs.usdc,
      abi: erc20Abi,
      functionName: "allowance",
      args: [user, addrs.creditor],
    }),
  ]);
  const assets =
    shares === 0n
      ? 0n
      : await publicClient.readContract({ ...pool, functionName: "convertToAssets", args: [shares] });
  return { shares, assets, maxWithdraw, maxDeposit, usdcBalance, usdcAllowance };
}

/** Oracle USD prices (1e18-scaled, per whole token). null when the oracle can't price the token. */
export interface PricesRaw {
  usdc: bigint | null;
  btc: bigint | null;
}

export async function readPrices(addrs: ProtocolAddresses): Promise<PricesRaw> {
  const price = (token: Address) =>
    publicClient
      .readContract({ address: addrs.oracle, abi: oracleAbi, functionName: "getPriceAndUnit", args: [token] })
      .then((r) => r[0])
      .catch(() => null);
  const [usdc, btc] = await Promise.all([price(addrs.usdc), price(addrs.mockBtc)]);
  return { usdc, btc };
}
