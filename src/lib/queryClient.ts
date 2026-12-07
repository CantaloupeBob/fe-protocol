import { QueryClient } from "@tanstack/react-query";
import { POLL } from "@/config/constants";
import { qk } from "@/queries/keys";
import type { AccountRaw } from "@/services/chain/account";
import { ApiError } from "./errors";

/** Shared so flows that outlive their component can still refresh data when they settle. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      refetchOnWindowFocus: true,
      // Don't hammer on errors the user has to fix (bad request, auth), do retry transient ones.
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 2,
    },
  },
});

/** Refresh everything an action may have changed (on-chain reads, Hyperliquid state, API state). */
export const refreshAll = () =>
  Promise.all(
    (["market", "lender", "account", "wallet", "hl", "agent", "triggers", "commands"] as const).map((k) =>
      queryClient.invalidateQueries({ queryKey: [k] }),
    ),
  );

const coreTotal = (raw: AccountRaw | undefined) => (raw?.core ? raw.core.spotUsdc + raw.core.perpEquityUsdc : null);

/**
 * Margin sent to Hyperliquid lands on Core asynchronously, after the EVM transaction is already confirmed, so the
 * first refresh still sees the old Core balance. Keep refreshing until the Account's Core balance moves (or give up).
 */
export async function refreshUntilCoreChanges(account: `0x${string}`, before: bigint | null): Promise<boolean> {
  const deadline = Date.now() + POLL.landingTimeout;
  while (Date.now() < deadline) {
    await refreshAll();
    const now = coreTotal(queryClient.getQueryData<AccountRaw>(qk.account(account)));
    if (now !== null && now !== before) return true;
    await new Promise((r) => setTimeout(r, POLL.landing));
  }
  return false;
}
