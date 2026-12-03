import { createConfig, http } from "wagmi";
import { injected } from "wagmi/connectors";
import { evmChain, hyperEvmRpcUrl } from "./network";

/** HyperEVM only. API requests are signed with EIP-712 typed data that has no chainId, so no network hop is needed. */
export const wagmiConfig = createConfig({
  chains: [evmChain],
  connectors: [injected()],
  transports: { [evmChain.id]: http(hyperEvmRpcUrl) } as Record<999 | 998, ReturnType<typeof http>>,
});

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig;
  }
}
