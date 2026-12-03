import { getAddress, parseAbiItem, parseEventLogs, type Address, type Hex } from "viem";
import { accountFactoryAbi } from "@/abi";
import { LOG_SCAN_CHUNK, LOG_SCAN_DEFAULT_LOOKBACK } from "@/config/constants";
import { env } from "@/config/env";
import { publicClient } from "./client";

const createAccountEvent = parseAbiItem(
  "event CreateAccount(address indexed accountOwner, address indexed account)",
);

export interface AccountScan {
  accounts: Address[];
  /** Highest block fully scanned; pass back as `cursor` next time to scan incrementally. */
  scannedTo: bigint;
}

/**
 * There is no "accounts of owner" lookup in the contracts or the API, so we read the factory's
 * `CreateAccount(accountOwner indexed, account indexed)` logs. The public HyperEVM RPC caps the block range of
 * `eth_getLogs`, hence the chunking. Set VITE_FACTORY_FROM_BLOCK to the factory's deploy block to bound the first scan.
 * (An API endpoint backed by be-protocol's existing CreateAccount watcher would replace this: docs/API_GAPS.md.)
 */
export async function scanOwnerAccounts(params: {
  factory: Address;
  owner: Address;
  /** Last block scanned in a previous run. */
  cursor?: bigint;
  signal?: AbortSignal;
}): Promise<AccountScan> {
  const head = await publicClient.getBlockNumber();
  const start =
    params.cursor !== undefined
      ? params.cursor + 1n
      : (env.factoryFromBlock ?? (head > LOG_SCAN_DEFAULT_LOOKBACK ? head - LOG_SCAN_DEFAULT_LOOKBACK : 0n));

  const ranges: Array<[bigint, bigint]> = [];
  for (let from = start; from <= head; from += LOG_SCAN_CHUNK) {
    const to = from + LOG_SCAN_CHUNK - 1n;
    ranges.push([from, to > head ? head : to]);
  }

  const found = new Set<Address>();
  const CONCURRENCY = 4;
  for (let i = 0; i < ranges.length; i += CONCURRENCY) {
    if (params.signal?.aborted) throw new DOMException("aborted", "AbortError");
    const batch = ranges.slice(i, i + CONCURRENCY);
    const results = await Promise.all(
      batch.map(([fromBlock, toBlock]) =>
        publicClient.getLogs({
          address: params.factory,
          event: createAccountEvent,
          args: { accountOwner: params.owner },
          fromBlock,
          toBlock,
        }),
      ),
    );
    for (const logs of results) for (const log of logs) found.add(getAddress(log.args.account!));
  }
  return { accounts: [...found], scannedTo: head };
}

/** The Account created by a `createAccount()` transaction, read from its CreateAccount log. */
export async function accountFromCreateTx(factory: Address, hash: Hex): Promise<Address> {
  const receipt = await publicClient.getTransactionReceipt({ hash });
  const [event] = parseEventLogs({ abi: accountFactoryAbi, eventName: "CreateAccount", logs: receipt.logs })
    .filter((l) => l.address.toLowerCase() === factory.toLowerCase());
  if (!event) throw new Error("The transaction didn't create an Account");
  return getAddress(event.args.account);
}

/** The factory is the source of truth for ownership (the API checks it the same way). */
export async function readAccountOwner(factory: Address, account: Address): Promise<Address | null> {
  const owner = await publicClient.readContract({
    address: factory,
    abi: accountFactoryAbi,
    functionName: "accountToUser",
    args: [account],
  });
  return owner === "0x0000000000000000000000000000000000000000" ? null : getAddress(owner);
}
