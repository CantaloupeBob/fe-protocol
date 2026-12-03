import type { Abi, Address, Hex, TransactionReceipt } from "viem";
import {
  getAccount,
  simulateContract,
  switchChain,
  waitForTransactionReceipt,
  writeContract,
} from "wagmi/actions";
import { evmChain } from "@/config/network";
import { wagmiConfig } from "@/config/wagmi";

export interface ContractCall {
  address: Address;
  abi: Abi;
  functionName: string;
  args?: readonly unknown[];
}

/** One transaction in a multi-step flow (e.g. approve, then deposit). */
export interface TxStep {
  id: string;
  label: string;
  call: ContractCall;
}

export function connectedAddress(): Address {
  const { address } = getAccount(wagmiConfig);
  if (!address) throw new Error("Connect your wallet first");
  return address;
}

export async function ensureChain(chainId: number): Promise<void> {
  const account = getAccount(wagmiConfig);
  if (!account.address) throw new Error("Connect your wallet first");
  if (account.chainId !== chainId) await switchChain(wagmiConfig, { chainId: chainId as never });
}

/** Dry-runs the call so reverts surface as readable protocol errors before the wallet prompt. */
export async function simulateCall(call: ContractCall): Promise<void> {
  await simulateContract(wagmiConfig, {
    ...call,
    account: connectedAddress(),
    chainId: evmChain.id,
  } as never);
}

export async function sendCall(call: ContractCall): Promise<Hex> {
  return writeContract(wagmiConfig, {
    ...call,
    account: connectedAddress(),
    chainId: evmChain.id,
  } as never);
}

export async function waitForReceipt(hash: Hex): Promise<TransactionReceipt> {
  const receipt = await waitForTransactionReceipt(wagmiConfig, {
    hash,
    chainId: evmChain.id,
    timeout: 120_000,
  });
  if (receipt.status === "reverted") throw new Error("The transaction reverted on-chain");
  return receipt;
}
