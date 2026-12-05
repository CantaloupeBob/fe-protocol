import { createPublicClient, http } from "viem";
import { evmChain, hyperEvmRpcUrl } from "@/config/network";

/**
 * Read-only HyperEVM client. Independent of the wallet so reads work (and stay on the right chain) while disconnected.
 * `batch.multicall` folds `readContract` calls issued in the same tick (e.g. from separate hooks) into one Multicall3 request.
 */
export const publicClient = createPublicClient({
  chain: evmChain,
  batch: { multicall: { batchSize: 8192, wait: 0 } },
  transport: http(hyperEvmRpcUrl, { timeout: 15_000, retryCount: 2 }),
});
