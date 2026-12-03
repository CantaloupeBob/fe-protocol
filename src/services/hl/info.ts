import { HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import type { Address } from "viem";
import { network } from "@/config/network";
import { D, dec, max, ZERO, type Dec } from "@/lib/decimal";

const transport = new HttpTransport({ isTestnet: network.isTestnet });
export const hlInfo = new InfoClient({ transport });

export interface HlPosition {
  coin: string;
  /** Signed: negative = short. */
  size: Dec;
  entryPx: Dec;
  positionValue: Dec;
  unrealizedPnl: Dec;
  marginUsed: Dec;
  liquidationPx: Dec | null;
  leverage: number;
}

/**
 * Where an Account's money is on Hyperliquid Core, straight from Hyperliquid's info API (public, CORS-enabled).
 * The Account contract address is the Hyperliquid user.
 */
export interface HlState {
  perp: {
    accountValue: Dec;
    marginUsed: Dec;
    /** Perp balance that isn't backing positions or orders. */
    withdrawable: Dec;
    positions: HlPosition[];
  };
  spot: {
    usdcTotal: Dec;
    usdcHold: Dec;
    usdcAvailable: Dec;
  };
  openOrders: number;
  fetchedAt: number;
}

export async function readHlState(account: Address): Promise<HlState> {
  const [perp, spot, orders] = await Promise.all([
    hlInfo.clearinghouseState({ user: account }),
    hlInfo.spotClearinghouseState({ user: account }),
    hlInfo.frontendOpenOrders({ user: account }),
  ]);

  const usdc = spot.balances.find((b) => b.coin === "USDC");
  const avail = (b?: { total: string; hold: string }) =>
    b ? max(dec(b.total).minus(b.hold), ZERO) : ZERO;

  return {
    perp: {
      accountValue: dec(perp.marginSummary.accountValue),
      marginUsed: dec(perp.marginSummary.totalMarginUsed),
      withdrawable: dec(perp.withdrawable),
      positions: perp.assetPositions
        .map(({ position: p }) => ({
          coin: p.coin,
          size: dec(p.szi),
          entryPx: dec(p.entryPx),
          positionValue: dec(p.positionValue),
          unrealizedPnl: dec(p.unrealizedPnl),
          marginUsed: dec(p.marginUsed),
          liquidationPx: p.liquidationPx ? dec(p.liquidationPx) : null,
          leverage: p.leverage.value,
        }))
        .filter((p) => !p.size.isZero()),
    },
    spot: {
      usdcTotal: usdc ? dec(usdc.total) : ZERO,
      usdcHold: usdc ? dec(usdc.hold) : ZERO,
      usdcAvailable: avail(usdc),
    },
    openOrders: orders.length,
    fetchedAt: Date.now(),
  };
}

export interface PerpMarket {
  name: string;
  maxLeverage: number;
  szDecimals: number;
}

export async function readPerpMarkets(): Promise<PerpMarket[]> {
  const { universe } = await hlInfo.meta();
  return universe
    .filter((u) => !u.isDelisted)
    .map((u) => ({ name: u.name, maxLeverage: u.maxLeverage, szDecimals: u.szDecimals }));
}

export async function readMids(): Promise<Record<string, Dec>> {
  const mids = await hlInfo.allMids();
  return Object.fromEntries(Object.entries(mids).map(([coin, px]) => [coin, new D(px)]));
}

/** Whether Hyperliquid knows this address at all. Fallback for the `coreUserExists` precompile. */
export async function hlUserExists(user: Address): Promise<boolean> {
  const { role } = await hlInfo.userRole({ user });
  return role !== "missing";
}
