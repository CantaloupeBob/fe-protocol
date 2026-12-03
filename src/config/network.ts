import { hyperEvm, hyperliquidEvmTestnet } from "viem/chains";
import type { Address } from "viem";
import { env, type HlNetwork } from "./env";

interface NetworkConfig {
  /** The HyperEVM chain contracts live on. */
  evmChain: typeof hyperEvm | typeof hyperliquidEvmTestnet;
  isTestnet: boolean;
  /** USDC on HyperEVM (HLConstants.usdc()). */
  usdc: Address;
}

export const NETWORKS: Record<HlNetwork, NetworkConfig> = {
  Testnet: {
    evmChain: hyperliquidEvmTestnet,
    isTestnet: true,
    usdc: "0x2B3370eE501B4a559b57D449569354196457D8Ab",
  },
  Mainnet: {
    evmChain: hyperEvm,
    isTestnet: false,
    usdc: "0xb88339CB7199b77E23DB6E890353E22632Ba630f",
  },
};

export const network = NETWORKS[env.network];
export const evmChain = network.evmChain;
export const hyperEvmRpcUrl = env.hyperEvmRpcUrl ?? evmChain.rpcUrls.default.http[0];
