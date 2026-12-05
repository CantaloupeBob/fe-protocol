import { hyperEvm, hyperliquidEvmTestnet as viemHyperliquidEvmTestnet } from "viem/chains";
import { defineChain, type Address } from "viem";
import { env, type HlNetwork } from "./env";

/** Canonical Multicall3 (deployed on both HyperEVM networks); viem's testnet definition omits it, so multicall would fail there. */
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11" as const;
const hyperliquidEvmTestnet = defineChain({
  ...viemHyperliquidEvmTestnet,
  contracts: { ...viemHyperliquidEvmTestnet.contracts, multicall3: { address: MULTICALL3 } },
});

interface NetworkConfig {
  /** The HyperEVM chain contracts live on. */
  evmChain: typeof hyperEvm | typeof hyperliquidEvmTestnet;
  isTestnet: boolean;
  /** USDC on HyperEVM (HLConstants.usdc()). */
  usdc: Address;
  /** Block explorer base URL, no trailing slash. */
  explorerUrl: string;
}

export const NETWORKS: Record<HlNetwork, NetworkConfig> = {
  Testnet: {
    evmChain: hyperliquidEvmTestnet,
    isTestnet: true,
    usdc: "0x2B3370eE501B4a559b57D449569354196457D8Ab",
    explorerUrl: "https://testnet.purrsec.com",
  },
  Mainnet: {
    evmChain: hyperEvm,
    isTestnet: false,
    usdc: "0xb88339CB7199b77E23DB6E890353E22632Ba630f",
    explorerUrl: "https://hyperevmscan.io",
  },
};

export const network = NETWORKS[env.network];
export const evmChain = network.evmChain;
export const hyperEvmRpcUrl = env.hyperEvmRpcUrl ?? evmChain.rpcUrls.default.http[0];

export const explorerUrl = (env.explorerUrl ?? network.explorerUrl).replace(/\/$/, "");
export const txExplorerUrl = (hash: string) => `${explorerUrl}/tx/${hash}`;
