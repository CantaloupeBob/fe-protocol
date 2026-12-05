import { getAddress, isAddress, type Address } from "viem";

export type HlNetwork = "Testnet" | "Mainnet";

function address(name: string, value: string | undefined): Address | undefined {
  if (!value) return undefined;
  if (!isAddress(value)) throw new Error(`${name} is not a valid address: ${value}`);
  return getAddress(value);
}

const rawNetwork = import.meta.env.VITE_HL_NETWORK ?? "Testnet";
if (rawNetwork !== "Testnet" && rawNetwork !== "Mainnet") {
  throw new Error(`VITE_HL_NETWORK must be "Testnet" or "Mainnet", got "${rawNetwork}"`);
}

export const env = {
  network: rawNetwork as HlNetwork,
  apiUrl: (import.meta.env.VITE_API_URL ?? "/api").replace(/\/$/, ""),
  addressRegistry: address("VITE_ADDRESS_REGISTRY", import.meta.env.VITE_ADDRESS_REGISTRY),
  mockBtc: address("VITE_MOCK_BTC", import.meta.env.VITE_MOCK_BTC),
  hyperEvmRpcUrl: import.meta.env.VITE_HYPEREVM_RPC_URL || undefined,
  explorerUrl: import.meta.env.VITE_EXPLORER_URL || undefined,
} as const;

/** Names of required variables that are not set. The app renders a setup screen instead of crashing. */
export function missingEnv(): string[] {
  const missing: string[] = [];
  if (!env.addressRegistry) missing.push("VITE_ADDRESS_REGISTRY");
  if (!env.mockBtc) missing.push("VITE_MOCK_BTC");
  return missing;
}
