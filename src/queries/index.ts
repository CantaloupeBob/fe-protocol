import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo } from "react";
import type { Address } from "viem";
import { POLL } from "@/config/constants";
import { buildFundsSnapshot, type FundsSnapshot } from "@/domain/funds";
import { toLenderView, toMarketView, toRateModel } from "@/domain/market";
import type { MarketView } from "@/domain/market";
import { toPositionView, type PositionView } from "@/domain/position";
import { getAgent, listCommands, listTriggers, type AgentWithApproval, type CommandDto, type TriggerDto } from "@/services/api/resources";
import { readAccount, readWallet, type AccountRaw, type WalletRaw } from "@/services/chain/account";
import { readOwnerAccounts } from "@/services/chain/accounts";
import { readLender, readMarket, readPrices, readRateModel } from "@/services/chain/market";
import { loadProtocolAddresses, type ProtocolAddresses } from "@/services/chain/protocol";
import { readHlState, readMids, readPerpMarkets, type HlState, type PerpMarket } from "@/services/hl/info";
import { D, fromUnits, type Dec } from "@/lib/decimal";
import { ORACLE_PRICE_DECIMALS } from "@/config/constants";
import { qk } from "./keys";

export function useProtocol() {
  return useQuery({ queryKey: qk.protocol, queryFn: loadProtocolAddresses, staleTime: Infinity, retry: 2 });
}

export function useMarket() {
  const protocol = useProtocol();
  return useQuery({
    queryKey: qk.market,
    queryFn: () => readMarket(protocol.data!),
    select: toMarketView,
    enabled: !!protocol.data,
    refetchInterval: POLL.market,
  });
}

/** Interest rate curve parameters. They only change when the owner edits the strategy, so read them rarely. */
export function useRateModel() {
  const protocol = useProtocol();
  return useQuery({
    queryKey: qk.rateModel,
    queryFn: () => readRateModel(protocol.data!),
    select: toRateModel,
    enabled: !!protocol.data,
    staleTime: 5 * 60_000,
  });
}

/** USD price per whole token. USDC falls back to $1 if the oracle can't answer; WBTC has no fallback. */
export function usePrices(): { usdc: Dec; btc: Dec | null } {
  const protocol = useProtocol();
  const q = useQuery({
    queryKey: qk.prices,
    queryFn: () => readPrices(protocol.data!),
    enabled: !!protocol.data,
    refetchInterval: POLL.market,
  });
  return useMemo(
    () => ({
      usdc: q.data?.usdc ? fromUnits(q.data.usdc, ORACLE_PRICE_DECIMALS) : new D(1),
      btc: q.data?.btc ? fromUnits(q.data.btc, ORACLE_PRICE_DECIMALS) : null,
    }),
    [q.data],
  );
}

export function useLender(user: Address | undefined) {
  const protocol = useProtocol();
  return useQuery({
    queryKey: qk.lender(user),
    queryFn: () => readLender(protocol.data!, user!),
    select: toLenderView,
    enabled: !!protocol.data && !!user,
    refetchInterval: POLL.market,
  });
}

/** Accounts the wallet owns, read from the factory. They only change when the user creates one, so don't refetch on focus. */
export function useOwnerAccounts(owner: Address | undefined) {
  const protocol = useProtocol();
  return useQuery({
    queryKey: qk.ownerAccounts(owner),
    queryFn: () => readOwnerAccounts(protocol.data!.factory, owner!),
    enabled: !!protocol.data && !!owner,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useAccountRaw(account: Address | undefined) {
  const protocol = useProtocol();
  return useQuery<AccountRaw>({
    queryKey: qk.account(account),
    queryFn: () => readAccount(protocol.data!, account!),
    enabled: !!protocol.data && !!account,
    refetchInterval: POLL.account,
  });
}

export function useWallet(user: Address | undefined, account: Address | undefined) {
  const protocol = useProtocol();
  return useQuery<WalletRaw>({
    queryKey: qk.wallet(user, account),
    queryFn: () => readWallet(protocol.data!, user!, account),
    enabled: !!protocol.data && !!user,
    refetchInterval: POLL.account,
  });
}

export function useHlState(account: Address | undefined) {
  return useQuery<HlState>({
    queryKey: qk.hl(account),
    queryFn: () => readHlState(account!),
    enabled: !!account,
    refetchInterval: POLL.hlState,
  });
}

export function useAgent(account: Address | undefined) {
  return useQuery<AgentWithApproval | null>({
    queryKey: qk.agent(account),
    queryFn: ({ signal }) => getAgent(account!, signal),
    enabled: !!account,
    refetchInterval: POLL.agent,
  });
}

export function useTriggers(user: Address | undefined, account: Address | undefined) {
  return useQuery<TriggerDto[]>({
    queryKey: qk.triggers(user, account),
    queryFn: ({ signal }) => listTriggers(user!, account, signal),
    enabled: !!user && !!account,
    refetchInterval: POLL.triggers,
  });
}

export function useCommands(user: Address | undefined, account: Address | undefined) {
  return useQuery<CommandDto[]>({
    queryKey: qk.commands(user, account),
    queryFn: ({ signal }) => listCommands(user!, account, signal),
    enabled: !!user && !!account,
    refetchInterval: POLL.triggers,
  });
}

export function usePerpMarkets() {
  return useQuery<PerpMarket[]>({ queryKey: qk.perpMarkets, queryFn: readPerpMarkets, staleTime: 5 * 60_000 });
}

export function useMids() {
  return useQuery<Record<string, Dec>>({ queryKey: qk.mids, queryFn: readMids, refetchInterval: POLL.hlState });
}

export interface AccountBundle {
  protocol: ProtocolAddresses;
  raw: AccountRaw;
  market: MarketView;
  position: PositionView;
}

/** Everything about the Account's loan in one place, or undefined while any part is still loading. */
export function useAccountBundle(account: Address | undefined): AccountBundle | undefined {
  const protocol = useProtocol().data;
  const raw = useAccountRaw(account).data;
  const market = useMarket().data;
  return useMemo(
    () => (protocol && raw && market ? { protocol, raw, market, position: toPositionView(raw, market) } : undefined),
    [protocol, raw, market],
  );
}

/** Where all of the user's USDC is right now. */
export function useFunds(user: Address | undefined, account: Address | undefined): FundsSnapshot | undefined {
  const bundle = useAccountBundle(account);
  const wallet = useWallet(user, account).data;
  const hl = useHlState(account).data;
  const agent = useAgent(account).data;
  return useMemo(() => {
    if (!bundle || !wallet) return undefined;
    return buildFundsSnapshot({
      raw: bundle.raw,
      wallet,
      hl,
      position: bundle.position,
      market: bundle.market,
      agent: !agent ? "none" : agent.approved ? "approved" : "unapproved",
    });
  }, [bundle, wallet, hl, agent]);
}

/** Refresh everything an action may have changed (on-chain reads, Hyperliquid state, API state). */
export function useRefreshAll() {
  const qc = useQueryClient();
  return useCallback(
    () =>
      Promise.all(
        (["market", "lender", "account", "wallet", "hl", "agent", "triggers", "commands"] as const).map((k) =>
          qc.invalidateQueries({ queryKey: [k] }),
        ),
      ),
    [qc],
  );
}

/** Calls `onDone` once when a flow's snapshot reaches a terminal status, e.g. to refetch after a transaction. */
export function useOnFlowDone(done: boolean, onDone: () => void) {
  useEffect(() => {
    if (done) onDone();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);
}
