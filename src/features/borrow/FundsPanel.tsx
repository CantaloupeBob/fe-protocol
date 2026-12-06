import { Token } from "@/components/Token";
import { useSelector } from "@xstate/react";
import { useMemo, useState } from "react";
import type { Address } from "viem";
import { AmountInput, Button, Card, List, Notice, Segmented } from "@/components/ui";
import { fromUnits } from "@/lib/decimal";
import { USDC_DECIMALS } from "@/config/constants";
import { CommandView } from "@/components/CommandRunner";
import { TxFlowView } from "@/components/TxFlowView";
import { transferRequest, validateTransfer } from "@/domain/command";
import {
  deriveFundsStage,
  fundsBuckets,
  moveOptions,
  type FundsSnapshot,
  type MoveOption,
} from "@/domain/funds";
import { fmt, parseAmountInput } from "@/lib/decimal";
import type { FundsMoveActor } from "@/machines/fundsMove.machine";
import type { TxFlowActor } from "@/machines/txFlow.machine";
import { refreshAll } from "@/lib/queryClient";
import { moveKey, startMove, stopActor, useCommandFlow, useMoveFlow } from "@/store/flows";
import { usePrices, useRefreshAll, useWallet, type AccountBundle } from "@/queries";
import { isInFlight, movesOf, useTransitStore } from "@/store/transit";
import { MOVE_LABELS } from "@/domain/moves";

/**
 * "Where is my money?" Every place USDC can sit, what the backend does automatically, and the manual moves the
 * owner can always make directly against the Account contract (no backend needed).
 */
export function FundsPanel({
  account,
  bundle,
  funds,
}: {
  account: Address;
  bundle: AccountBundle;
  funds: FundsSnapshot;
}) {
  const status = deriveFundsStage(funds);
  const options = moveOptions(funds);
  const [active, setActive] = useState<MoveOption["kind"] | null>(null);
  const allMoves = useTransitStore((s) => s.moves);
  const moves = useMemo(() => movesOf(allMoves, account), [allMoves, account]);
  const dismiss = useTransitStore((s) => s.dismiss);
  const inFlight = moves.filter(isInFlight);
  const move = useMoveFlow(account);

  return (
    <Card title="Funds" id="funds">
      <div className="mb-5">
        <p className="text-sm">{status.headline}</p>
        <Notice>{status.detail}</Notice>
      </div>

      <table className="data-table">
        <thead>
          <tr>
            <th>Location</th>
            <th>Balance</th>
          </tr>
        </thead>
        <tbody>
          {fundsBuckets(funds).map((b) => (
            <tr key={b.id}>
              <td>
                {b.label.startsWith("Hyperliquid") ? <Token symbol="Hyperliquid">{b.label}</Token> : b.label}
                <span className="block text-xs text-slate-soft">{b.note}</span>
              </td>
              <td className="whitespace-nowrap">
                <Token symbol="USDC">{fmt(b.amount, 2)} USDC</Token>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {inFlight.length > 0 && (
        <div className="mt-6">
          <p className="stat-label mb-2">In transit</p>
          {inFlight.map((m) => (
            <div key={m.id} className="flex items-center justify-between gap-3 py-2 text-sm border-t border-line">
              <span>
                <span className="dot mr-2" />
                {fmt(parseAmountInput(m.amount), 6)} USDC · {MOVE_LABELS[m.kind]} ·{" "}
                <span className="text-fog">{m.status === "delayed" ? "waiting for Hyperliquid" : "landing"}</span>
                {m.note && <span className="text-slate-soft"> – {m.note}</span>}
              </span>
              <Button className="chip" onClick={() => dismiss(m.id)}>Dismiss</Button>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8">
        <p className="stat-label">Transfer</p>
        <p className="mt-1 mb-3 text-xs text-slate-soft">
          Signed from your wallet against your Account, never through the backend. Each hop can take a minute to land
          on Hyperliquid. Spot ↔ perp transfers live in the Trade tab.
        </p>
        {move ? (
          <MoveRun actor={move} onClose={() => stopActor(moveKey(account))} />
        ) : (
          options.map((o) => (
          <div key={o.kind} className="py-3 border-t border-line">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm">
                {o.label}
                {!o.enabled && o.disabledReason && (
                  <span className="block text-xs text-slate-soft">{o.disabledReason}</span>
                )}
              </span>
              <Button
                className="chip"
                disabled={!o.enabled || (active !== null && active !== o.kind)}
                onClick={() => setActive(active === o.kind ? null : o.kind)}
              >
                {active === o.kind ? "Close" : "Move"}
              </Button>
            </div>
            {active === o.kind && (
              <MoveForm key={o.kind} option={o} account={account} bundle={bundle} onDone={() => setActive(null)} />
            )}
          </div>
        ))
        )}
      </div>
    </Card>
  );
}

/**
 * Spot <-> perp is done by the Account's agent (a contract can't sign Hyperliquid's usdClassTransfer). The backend does
 * spot -> perp automatically for bridged loan margin; these let the user do either direction on demand.
 */
export function SpotPerpTransfer({ account, funds }: { account: Address; funds: FundsSnapshot }) {
  const refresh = useRefreshAll();
  const enabled = funds.agent === "approved";
  const { usdc: usdcPrice } = usePrices();
  const [direction, setDirection] = useState<"spot_to_perp" | "perp_to_spot">("spot_to_perp");
  const [text, setText] = useState("");
  const { flow: started, start: startTransfer, close: closeTransfer } = useCommandFlow(`transfer:${account}`);

  const max = direction === "spot_to_perp" ? funds.coreSpot : funds.perpFree;
  const { amount, error } = validateTransfer(text, max);

  return (
    <div>
      {!enabled && <Notice kind="warn">Enable trading first: only an approved agent can move funds between spot and perp.</Notice>}
      <fieldset disabled={!enabled || !!started}>
        <Segmented
          value={direction}
          onChange={(d) => { setDirection(d); setText(""); }}
          options={[
            { value: "spot_to_perp", label: "Spot → Perp" },
            { value: "perp_to_spot", label: "Perp → Spot" },
          ]}
        />
        <AmountInput
          label={direction === "spot_to_perp" ? `Available ${fmt(funds.coreSpot, 2)} in spot` : `Free ${fmt(funds.perpFree, 2)} in perp`}
          unit="USDC"
          value={text}
          onChange={setText}
          max={max}
          price={usdcPrice}
        />
        {error && <Notice kind="error">{error}</Notice>}
      </fieldset>
      {started ? (
        <CommandView
          actor={started}
          onClose={() => {
            closeTransfer();
            setText("");
          }}
        />
      ) : (
        <Button className="btn-primary btn-block" disabled={!enabled || !amount || !!error || amount.lte(0)} onClick={() =>
            amount &&
            startTransfer({
              account,
              request: transferRequest(direction, amount),
              label: direction === "spot_to_perp" ? "Spot to perp" : "Perp to spot",
              onSettled: () => void refresh(),
            })
          }>
          Transfer
        </Button>
      )}
    </div>
  );
}

function MoveForm({
  option,
  account,
  bundle,
  onDone,
}: {
  option: MoveOption;
  account: Address;
  bundle: AccountBundle;
  onDone: () => void;
}) {
  const [text, setText] = useState("");
  const amount = parseAmountInput(text);
  // The Account's owner is the connected wallet.
  const walletRaw = useWallet(bundle.raw?.owner, account).data;
  const { usdc: usdcPrice } = usePrices();
  // Only these two moves pull USDC from the connected wallet.
  const fromWallet = option.kind === "depositToSpot" || option.kind === "depositToPerp";

  const errors: string[] = [];
  if (text !== "" && (!amount || amount.lte(0))) errors.push("Enter an amount");
  else if (amount && amount.gt(option.max)) errors.push(`At most ${fmt(option.max, 6)} USDC`);
  else if (amount && amount.decimalPlaces() > 6) errors.push("USDC has 6 decimals");
  if (option.kind === "depositToSpot" && amount && amount.lte(1)) {
    errors.push("The first bridge must be more than the 1 USDC activation fee");
  }
  const canStart = !!amount && amount.gt(0) && errors.length === 0;

  return (
    <div className="mt-3">
      <List kind="info" items={option.notes} />
      {option.kind === "depositToSpot" && amount && amount.gt(1) && (
        <Notice kind="warn">{fmt(amount.minus(1), 6)} USDC will arrive after the 1 USDC activation fee.</Notice>
      )}
      <AmountInput
        label="Amount"
        unit="USDC"
        value={text}
        onChange={setText}
        max={option.max}
        price={usdcPrice}
        balance={fromWallet && walletRaw ? fromUnits(walletRaw.usdc, USDC_DECIMALS) : undefined}
      />
      <List kind="error" items={errors} />
      <Button
        className="btn-primary btn-block"
        disabled={!canStart}
        onClick={() => {
          if (!amount) return;
          startMove(account, { addrs: bundle.protocol, account, kind: option.kind, amount: amount.toFixed() }, () => void refreshAll());
          onDone();
        }}
      >
        {MOVE_LABELS[option.kind]}
      </Button>
    </div>
  );
}

function MoveRun({ actor, onClose }: { actor: FundsMoveActor; onClose: () => void }) {
  const refresh = useRefreshAll();
  const snap = useSelector(actor, (s) => s);
  const tx = snap.children.moveTx as TxFlowActor | undefined;

  const refreshAndClose = () => {
    void refresh();
    onClose();
  };

  if (snap.matches("snapshotting")) return <div className="flow"><Notice>Reading balances…</Notice></div>;
  if (snap.matches("submitting") && tx) return <TxFlowView actor={tx} />;
  if (snap.matches("landing"))
    return <div className="flow"><Notice>Transaction confirmed. Waiting for the funds to show up on their destination…</Notice></div>;
  if (snap.matches("delayed"))
    return (
      <div className="flow">
        <Notice kind="warn">
          The transaction confirmed but the funds haven't shown up yet. They are in transit, not lost, and are tracked
          under "In transit".
        </Notice>
        <div className="flex gap-2">
          <Button onClick={() => actor.send({ type: "RETRY" })}>Keep waiting</Button>
          <Button onClick={() => { actor.send({ type: "CLOSE" }); refreshAndClose(); }}>Close</Button>
        </div>
      </div>
    );
  if (snap.matches("failed"))
    return (
      <div className="flow">
        <Notice kind="error">{snap.context.error}</Notice>
        <div className="flex gap-2">
          <Button onClick={() => actor.send({ type: "RETRY" })}>Retry</Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    );
  if (snap.matches("landed"))
    return (
      <div className="flow">
        <Notice kind="ok">Funds arrived.</Notice>
        <Button onClick={refreshAndClose}>Done</Button>
      </div>
    );
  return (
    <div className="flow">
      <Notice>Cancelled.</Notice>
      <Button onClick={onClose}>Close</Button>
    </div>
  );
}
