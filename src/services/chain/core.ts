import { decodeAbiParameters, encodeAbiParameters, type Address } from "viem";
import { CORE_USER_EXISTS_PRECOMPILE } from "@/config/constants";
import { hlUserExists } from "@/services/hl/info";
import { publicClient } from "./client";

/**
 * Whether the Hyperliquid Core account for `account` exists (i.e. has been activated).
 *
 * This is the exact check `Account.borrow` makes to decide between "margin straight to perp" and "margin to
 * spot, which also activates the account for 1 USDC", so we read the same precompile. If the RPC can't serve
 * the precompile call we fall back to Hyperliquid's info API, which can lag the EVM view by a block or two.
 */
export async function readCoreUserExists(account: Address): Promise<boolean> {
  try {
    const { data } = await publicClient.call({
      to: CORE_USER_EXISTS_PRECOMPILE,
      data: encodeAbiParameters([{ type: "address" }], [account]),
    });
    if (!data) throw new Error("empty precompile response");
    const [exists] = decodeAbiParameters([{ type: "bool" }], data);
    return exists;
  } catch {
    return hlUserExists(account);
  }
}
