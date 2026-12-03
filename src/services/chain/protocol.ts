import type { Address } from "viem";
import { registryAbi } from "@/abi";
import { env } from "@/config/env";
import { network } from "@/config/network";
import { publicClient } from "./client";

export interface ProtocolAddresses {
  registry: Address;
  factory: Address;
  oracle: Address;
  /** The USDC lending pool. */
  creditor: Address;
  usdc: Address;
  /** Collateral token. */
  mockBtc: Address;
}

/**
 * Everything except the registry and the (testnet) collateral token is resolved on-chain, so redeploying the
 * factory, oracle or pool only needs the registry to be re-wired.
 */
export async function loadProtocolAddresses(): Promise<ProtocolAddresses> {
  const registry = env.addressRegistry;
  const mockBtc = env.mockBtc;
  if (!registry || !mockBtc) throw new Error("VITE_ADDRESS_REGISTRY and VITE_MOCK_BTC must be set");

  const usdc = network.usdc;
  const [factory, oracle, creditor] = await Promise.all([
    publicClient.readContract({ address: registry, abi: registryAbi, functionName: "accountFactory" }),
    publicClient.readContract({ address: registry, abi: registryAbi, functionName: "oracle" }),
    publicClient.readContract({
      address: registry,
      abi: registryAbi,
      functionName: "resolveCreditor",
      args: [usdc],
    }),
  ]);
  return { registry, factory, oracle, creditor, usdc, mockBtc };
}
