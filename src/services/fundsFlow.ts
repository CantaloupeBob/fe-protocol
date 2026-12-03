import type { Address } from "viem";
import { erc20Abi } from "@/abi";
import { POLL, USDC_DECIMALS } from "@/config/constants";
import { fromUnits, ZERO } from "@/lib/decimal";
import { hasLanded, type FundsBaseline, type MoveKind } from "@/domain/funds";
import { publicClient } from "@/services/chain/client";
import { readCoreUserExists } from "@/services/chain/core";
import type { ProtocolAddresses } from "@/services/chain/protocol";
import { readHlState } from "@/services/hl/info";

/** The five numbers `hasLanded` compares, read fresh and cheaply (no oracle or LTV reads). */
export async function readFundsBaseline(
  addrs: ProtocolAddresses,
  owner: Address,
  account: Address,
): Promise<FundsBaseline> {
  const bal = (who: Address) =>
    publicClient.readContract({ address: addrs.usdc, abi: erc20Abi, functionName: "balanceOf", args: [who] });
  const [wallet, onAccount, coreActive, hl] = await Promise.all([
    bal(owner),
    bal(account),
    readCoreUserExists(account),
    readHlState(account).catch(() => undefined),
  ]);
  return {
    walletUsdc: fromUnits(wallet, USDC_DECIMALS),
    accountEvmUsdc: fromUnits(onAccount, USDC_DECIMALS),
    coreActive,
    coreSpot: hl?.spot.usdcAvailable ?? ZERO,
    corePerp: hl?.perp.accountValue ?? ZERO,
  };
}

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new DOMException("aborted", "AbortError"));
    });
  });

/**
 * Core actions (bridges, spot<->perp) are asynchronous: the EVM transaction confirming does *not* mean the money has
 * arrived. Poll balances until the expected change shows up, or give up with an error the machine treats as "delayed".
 */
export async function waitForLanding(
  p: {
    addrs: ProtocolAddresses;
    owner: Address;
    account: Address;
    kind: MoveKind;
    baseline: FundsBaseline;
  },
  signal: AbortSignal,
  opts: { intervalMs?: number; timeoutMs?: number } = {},
): Promise<FundsBaseline> {
  const deadline = Date.now() + (opts.timeoutMs ?? POLL.landingTimeout);
  while (Date.now() < deadline) {
    await sleep(opts.intervalMs ?? POLL.landing, signal);
    const now = await readFundsBaseline(p.addrs, p.owner, p.account).catch(() => undefined);
    if (now && hasLanded(p.kind, p.baseline, now)) return now;
  }
  throw new Error("Funds haven't shown up yet");
}
