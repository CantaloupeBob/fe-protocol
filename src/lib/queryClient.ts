import { QueryClient } from "@tanstack/react-query";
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
