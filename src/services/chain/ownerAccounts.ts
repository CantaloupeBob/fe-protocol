import { getAddress, type Address } from "viem";
import { listAccountsApi } from "@/services/api/resources";
import { useSessionStore } from "@/store/session";
import { readAccountOwner, scanOwnerAccounts } from "./accounts";

/**
 * The wallet's Accounts, from three sources of decreasing quality:
 *  1. api-protocol's `GET /v1/accounts`, which reads the Ponder index (idx-protocol). Cheap, and tracks ownership transfers.
 *  2. Accounts remembered locally (created in this app, or added by address).
 *  3. Only if the API is unreachable or knows of none: an incremental scan of the factory's CreateAccount logs
 *     (slow on a public RPC: block ranges are capped), resuming from a persisted cursor.
 * Whatever the source, the factory has the last word: every candidate is checked with `accountToUser`, because
 * ownership can be transferred.
 */
export async function readOwnerAccountsCached(factory: Address, owner: Address): Promise<Address[]> {
  const session = useSessionStore.getState();
  const found = new Set<Address>(session.known[owner.toLowerCase()] ?? []);

  let apiFailed = false;
  try {
    for (const a of await listAccountsApi(owner)) found.add(getAddress(a.address));
  } catch {
    apiFailed = true;
  }

  let scanError: unknown;
  if (apiFailed || found.size === 0) {
    const cursorRaw = session.scanCursor[owner.toLowerCase()];
    try {
      const scan = await scanOwnerAccounts({
        factory,
        owner,
        cursor: cursorRaw ? BigInt(cursorRaw) : undefined,
      });
      scan.accounts.forEach((a) => found.add(a));
      useSessionStore.getState().rememberAccounts(owner, scan.accounts, scan.scannedTo);
    } catch (e) {
      // Fall back to what we already know rather than hiding accounts because an RPC call failed.
      scanError = e;
    }
  }

  const candidates = [...found];
  useSessionStore.getState().rememberAccounts(owner, candidates);
  const owners = await Promise.all(candidates.map((a) => readAccountOwner(factory, a).catch(() => owner)));
  const mine = candidates.filter((_, i) => owners[i] === owner);
  if (mine.length === 0 && scanError) throw scanError;
  return mine;
}
