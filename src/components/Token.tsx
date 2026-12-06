import type { ReactNode } from "react";
import hyperliquid from "@/assets/tokens/hyperliquid.jpg";
import usdc from "@/assets/tokens/usdc.svg";
import wbtc from "@/assets/tokens/wbtc.svg";

export type TokenSymbol = "USDC" | "WBTC" | "Hyperliquid";

const ICONS: Record<TokenSymbol, string> = { USDC: usdc, WBTC: wbtc, Hyperliquid: hyperliquid };

export const isTokenSymbol = (s: string): s is TokenSymbol => s in ICONS;

export function TokenIcon({ symbol, size = 16 }: { symbol: TokenSymbol; size?: number }) {
  return (
    <img
      src={ICONS[symbol]}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      className="token-icon"
      style={{ width: size, height: size }}
    />
  );
}

/** A logo next to its label. Defaults to the symbol as the label. */
export function Token({ symbol, size, children }: { symbol: TokenSymbol; size?: number; children?: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap align-middle">
      <TokenIcon symbol={symbol} size={size} />
      <span>{children ?? symbol}</span>
    </span>
  );
}
