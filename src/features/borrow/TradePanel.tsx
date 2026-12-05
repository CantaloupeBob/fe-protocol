import { useEffect, useRef, useState } from "react";
import type { Address } from "viem";
import { CommandRunner } from "@/components/CommandRunner";
import { Button, Card, List, Notice } from "@/components/ui";
import { closeRequest, emptyOpenDraft, toOpenRequest, validateOpenNow } from "@/domain/command";
import type { TradeDraft, TriggerContext } from "@/domain/trigger";
import { fmt, fmtUsd, type Dec } from "@/lib/decimal";
import { useCommands, useHlState, useMids, usePerpMarkets, useRefreshAll } from "@/queries";
import type { CommandDto, CommandRequest } from "@/services/api/resources";

interface Props {
  user: Address;
  account: Address;
  /** The agent is approved on Hyperliquid: only then can it trade. */
  tradingEnabled: boolean;
  perpFree: Dec;
}

type Run = { id: number; label: string; request: CommandRequest } | null;

/**
 * Trade right now through the Account's agent (as opposed to arming a trigger): see positions, open a market
 * position, close part or all of one, cancel resting orders. Each action is one EIP-712 signed command.
 */
export function TradePanel({ user, account, tradingEnabled, perpFree }: Props) {
  const refresh = useRefreshAll();
  const hl = useHlState(account).data;
  const [run, setRun] = useState<Run>(null);
  const start = (label: string, request: CommandRequest) => setRun({ id: Date.now(), label, request });

  const positions = hl?.perp.positions ?? [];

  return (
    <Card title="Trade now">
      {!tradingEnabled && <Notice kind="warn">Enable trading (Trading agent panel) before trading.</Notice>}

      <p className="stat-label !mt-8 mb-2 block">Positions</p>
      {positions.length === 0 && <Notice>No open positions.</Notice>}
      <ul>
        {positions.map((p) => (
          <li key={p.coin} className="border-t py-2">
            <strong>
              {p.size.isNegative() ? "Short" : "Long"} {p.coin}
            </strong>{" "}
            {fmt(p.size.abs(), 5)} @ {fmt(p.entryPx, 2)} · value {fmtUsd(p.positionValue)} · PnL {fmtUsd(p.unrealizedPnl)} · {p.leverage}x
            {p.liquidationPx && <> · liq. {fmt(p.liquidationPx, 2)}</>}
            <div className="flex gap-2 mt-1">
              {[25, 50, 100].map((pct) => (
                <Button
                  key={pct}
                  disabled={!tradingEnabled || !!run}
                  onClick={() => start(`Close ${pct}% of ${p.coin}`, closeRequest(p.coin, pct))}
                >
                  Close {pct}%
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>

      <div className="my-2">
        <span>
          Open orders (including take profit / stop loss): <strong>{hl?.openOrders ?? 0}</strong>{" "}
        </span>
        <Button
          disabled={!tradingEnabled || !!run || !hl || hl.openOrders === 0}
          onClick={() => start("Cancel all orders", { type: "cancel_orders", asset: null })}
        >
          Cancel all orders
        </Button>
      </div>

      {run && (
        <div className="my-2 border p-2">
          <CommandRunner
            key={run.id}
            account={account}
            request={run.request}
            label={run.label}
            onSettled={() => void refresh()}
            onClose={() => setRun(null)}
          />
        </div>
      )}

      <OpenNowForm
        tradingEnabled={tradingEnabled}
        busy={!!run}
        perpFree={perpFree}
        onSubmit={(request) => start(`${request.type === "open_position" && request.isLong ? "Buy" : "Sell"} ${request.type === "open_position" ? request.asset : ""}`, request)}
      />

      <RecentCommands user={user} account={account} />
    </Card>
  );
}

function OpenNowForm({
  tradingEnabled,
  busy,
  perpFree,
  onSubmit,
}: {
  tradingEnabled: boolean;
  busy: boolean;
  perpFree: Dec;
  onSubmit: (r: CommandRequest) => void;
}) {
  const markets = usePerpMarkets().data;
  const mids = useMids().data;
  const [draft, setDraft] = useState<TradeDraft>(emptyOpenDraft());
  const [touched, setTouched] = useState(false);
  const edit = (patch: Partial<TradeDraft>) => setDraft((d) => ({ ...d, ...patch }));

  const ctx = useRef<TriggerContext>({ mid: null, perpFree, assetMaxLeverage: null, now: Date.now() });
  ctx.current = {
    mid: mids?.[draft.asset] ?? null,
    perpFree,
    assetMaxLeverage: markets?.find((m) => m.name === draft.asset)?.maxLeverage ?? null,
    now: Date.now(),
  };
  const v = validateOpenNow(draft, ctx.current);
  const mid = mids?.[draft.asset];

  return (
    <div className="mt-3">
      <p className="stat-label !mt-8 mb-2 block">Open a position now (market order)</p>
      <fieldset disabled={busy || !tradingEnabled} className="grid gap-2">
        <label>
          Asset{" "}
          <select value={draft.asset} onChange={(e) => edit({ asset: e.target.value })}>
            {(markets ?? [{ name: draft.asset, maxLeverage: 0, szDecimals: 0 }]).map((m) => (
              <option key={m.name} value={m.name}>
                {m.name}
              </option>
            ))}
          </select>{" "}
          {mid && <span className="text-sm opacity-70">mid {fmt(mid, 2)}</span>}
        </label>
        <label>
          Side{" "}
          <select value={draft.isLong ? "long" : "short"} onChange={(e) => edit({ isLong: e.target.value === "long" })}>
            <option value="long">Long (buy)</option>
            <option value="short">Short (sell)</option>
          </select>
        </label>
        <Field label="Position size (notional USDC)" value={draft.sizeUsdc} onChange={(x) => edit({ sizeUsdc: x })} error={touched ? v.errors.sizeUsdc : undefined} />
        <Field label="Leverage (x)" value={draft.leverage} onChange={(x) => edit({ leverage: x })} error={touched ? v.errors.leverage : undefined} />
        <label>
          Margin mode{" "}
          <select value={draft.marginMode} onChange={(e) => edit({ marginMode: e.target.value as "cross" | "isolated" })}>
            <option value="cross">Cross</option>
            <option value="isolated">Isolated</option>
          </select>
        </label>
        <Field label="Max slippage (bps)" value={draft.maxSlippageBps} onChange={(x) => edit({ maxSlippageBps: x })} error={touched ? v.errors.maxSlippageBps : undefined} />
        <Field label="Take profit (% from entry, optional)" value={draft.takeProfitPct} onChange={(x) => edit({ takeProfitPct: x })} error={touched ? v.errors.takeProfitPct : undefined} />
        <Field label="Stop loss (% from entry, optional)" value={draft.stopLossPct} onChange={(x) => edit({ stopLossPct: x })} error={touched ? v.errors.stopLossPct : undefined} />
      </fieldset>
      {v.marginRequired && (
        <Notice>
          Margin needed: about {fmt(v.marginRequired, 2)} USDC (you have {fmt(perpFree, 2)} free in perp).
        </Notice>
      )}
      {touched && <List kind="error" items={v.blocking} />}
      <List kind="warn" items={v.warnings} />
      <Button
        className="btn-primary mt-4"
        disabled={busy || !tradingEnabled}
        onClick={() => {
          setTouched(true);
          if (v.valid) onSubmit(toOpenRequest(draft));
        }}
      >
        {draft.isLong ? "Buy" : "Sell"} {draft.asset} at market
      </Button>
    </div>
  );
}

function Field({ label, value, onChange, error }: { label: string; value: string; onChange: (v: string) => void; error?: string }) {
  return (
    <label>
      {label} <input className="w-40 max-w-full" value={value} onChange={(e) => onChange(e.target.value.replace(",", "."))} />
      {error && <Notice kind="error">{error}</Notice>}
    </label>
  );
}

const TYPE_LABEL: Record<CommandDto["type"], string> = {
  open_position: "Open position",
  close_position: "Close position",
  cancel_orders: "Cancel orders",
  transfer: "Transfer",
};

function RecentCommands({ user, account }: { user: Address; account: Address }) {
  const { data: commands } = useCommands(user, account);
  const refresh = useRefreshAll();
  const lastDone = useRef<string | null>(null);

  // A command finishing elsewhere (another tab, or one we stopped waiting on) should refresh balances too.
  const newest = commands?.find((c) => c.status === "done" || c.status === "failed");
  useEffect(() => {
    if (newest && lastDone.current !== null && lastDone.current !== newest.id) void refresh();
    if (newest) lastDone.current = newest.id;
  }, [newest, refresh]);

  if (!commands || commands.length === 0) return null;
  return (
    <div className="mt-3">
      <p className="stat-label !mt-8 mb-2 block">Recent actions</p>
      <ul>
        {commands.map((c) => (
          <li key={c.id} className="border-t py-1 text-sm">
            <strong>{c.status}</strong> · {TYPE_LABEL[c.type]}
            {typeof c.params.asset === "string" ? ` ${c.params.asset}` : ""} · {new Date(c.createdAt).toLocaleTimeString()}
            {c.result?.summary && <div className="opacity-70">{c.result.summary}</div>}
            {c.error && <Notice kind="error">{c.error}</Notice>}
          </li>
        ))}
      </ul>
    </div>
  );
}
