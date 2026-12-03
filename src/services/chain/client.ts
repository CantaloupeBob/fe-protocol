import { createPublicClient, http } from "viem";
import { evmChain, hyperEvmRpcUrl } from "@/config/network";

/** Read-only HyperEVM client. Independent of the wallet so reads work (and stay on the right chain) while disconnected. */
export const publicClient = createPublicClient({
  chain: evmChain,
  transport: http(hyperEvmRpcUrl, { timeout: 15_000, retryCount: 2 }),
});
