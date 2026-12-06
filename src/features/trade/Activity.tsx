import { useEffect, useRef } from "react";
import type { Address } from "viem";
import { CommandView } from "@/components/CommandRunner";
import { Button, Notice } from "@/components/ui";
import { closeRequest } from "@/domain/command";
import { fmt, fmtUsd } from "@/lib/decimal";
import { useCommandFlow } from "@/store/flows";
import { useRefreshAll } from "@/queries";
import type { CommandDto, CommandRequest } from "@/services/api/resources";
import type { HlPosition } from "@/services/hl/info";

function useRun(account: Address, scope: string) {
  const refresh = useRefreshAll();
  const { flow, start, close } = useCommandFlow(`activity:${scope}:${account}`);
  return {
    busy: !!flow,
    start: (label: string, request: CommandRequest) => start({ account, label, request, onSettled: () => void refresh() }),
    view: flow && <CommandView actor={flow} onClose={close} />,
  };
}

export function PositionsTable({
  account,
  positions,
  tradingEnabled,
  onSelect,
}: {
  account: Address;
  positions: HlPosition[];
  tradingEnabled: boolean;
  /** Called when a market name is clicked, so the order ticket can switch to it. */
  onSelect?: (coin: string) => void;
}) {
  const { busy, start, view } = useRun(account, "positions");
  if (positions.length === 0) return <p className="empty">No open positions.</p>;
  return (
    <div>
      <div className="overflow-x-auto">
        <table className="data-table">
          <thead>
            <tr>
              <th>Market</th>
              <th>Size</th>
              <th>Value</th>
              <th>Entry</th>
              <th>Liq. price</th>
              <th>PnL</th>
              <th>Close</th>
            </tr>
          </thead>
          <tbody>
            {positions.map((p) => {
              const short = p.size.isNegative();
              return (
                <tr key={p.coin}>
                  <td className="whitespace-nowrap">
                    <span className={short ? "tone-short" : "tone-long"}>{short ? "Short" : "Long"}</span>{" "}
                    {onSelect ? (
                      <button type="button" className="link-btn" title={`Trade ${p.coin}`} onClick={() => onSelect(p.coin)}>
                        {p.coin}
                      </button>
                    ) : (
                      p.coin
                    )}
                    <span className="block text-xs text-fog">{p.leverage}x</span>
                  </td>
                  <td>{fmt(p.size.abs(), 5)}</td>
                  <td>{fmtUsd(p.positionValue)}</td>
                  <td>{fmt(p.entryPx, 2)}</td>
                  <td>{p.liquidationPx ? fmt(p.liquidationPx, 2) : "-"}</td>
                  <td className={p.unrealizedPnl.isNegative() ? "tone-short" : p.unrealizedPnl.gt(0) ? "tone-long" : ""}>
                    {fmtUsd(p.unrealizedPnl)}
                  </td>
                  <td>
                    <div className="inline-flex gap-1">
                      {[25, 50, 100].map((pct) => (
                        <Button
                          key={pct}
                          className="chip"
                          aria-label={`Close ${pct}% of ${p.coin}`}
                          disabled={!tradingEnabled || busy}
                          onClick={() => start(`Close ${pct}% of ${p.coin}`, closeRequest(p.coin, pct))}
                        >
                          {pct === 100 ? "All" : `${pct}%`}
                        </Button>
                      ))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {view}
    </div>
  );
}

export function OpenOrders({
  account,
  count,
  tradingEnabled,
}: {
  account: Address;
  count: number;
  tradingEnabled: boolean;
}) {
  const { busy, start, view } = useRun(account, "orders");
  if (count === 0 && !view) return <p className="empty">No open orders.</p>;
  return (
    <div>
      <div className="flex items-center justify-between gap-4 py-3 text-sm">
        <span>
          {count} resting order{count === 1 ? "" : "s"}
          <span className="block text-xs text-slate-soft">Includes take profit / stop loss orders.</span>
        </span>
        <Button
          className="chip"
          disabled={!tradingEnabled || busy || count === 0}
          onClick={() => start("Cancel all orders", { type: "cancel_orders", asset: null })}
        >
          Cancel all
        </Button>
      </div>
      {view}
    </div>
  );
}

const TYPE_LABEL: Record<CommandDto["type"], string> = {
  open_position: "Open position",
  close_position: "Close position",
  cancel_orders: "Cancel orders",
  transfer: "Transfer",
};

export function CommandHistory({ commands }: { commands: CommandDto[] | undefined }) {
  if (!commands || commands.length === 0) return <p className="empty">No actions yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="data-table">
        <thead>
          <tr>
            <th>Time</th>
            <th>Action</th>
            <th>Result</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {commands.map((c) => (
            <tr key={c.id}>
              <td className="whitespace-nowrap text-fog">{new Date(c.createdAt).toLocaleTimeString()}</td>
              <td className="whitespace-nowrap">
                {TYPE_LABEL[c.type]}
                {typeof c.params.asset === "string" ? ` ${c.params.asset}` : ""}
              </td>
              <td className="text-fog">
                {c.result?.summary}
                {c.error && <Notice kind="error">{c.error}</Notice>}
              </td>
              <td className={`capitalize ${c.status === "failed" ? "tone-bad" : "text-fog"}`}>{c.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A command finishing elsewhere (another tab, or one we stopped waiting on) should refresh balances too. */
export function useRefreshOnCommandDone(commands: CommandDto[] | undefined) {
  const refresh = useRefreshAll();
  const lastDone = useRef<string | null>(null);
  const newest = commands?.find((c) => c.status === "done" || c.status === "failed");
  useEffect(() => {
    if (newest && lastDone.current !== null && lastDone.current !== newest.id) void refresh();
    if (newest) lastDone.current = newest.id;
  }, [newest, refresh]);
}
