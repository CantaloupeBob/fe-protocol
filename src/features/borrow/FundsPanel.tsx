import { useActorRef, useSelector } from "@xstate/react";
import { useMemo, useState } from "react";
import type { Address } from "viem";
import { AmountInput, Button, Card, List, Notice } from "@/components/ui";
import { fromUnits } from "@/lib/decimal";
import { USDC_DECIMALS } from "@/config/constants";
import { CommandRunner } from "@/components/CommandRunner";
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
import { fundsMoveMachine } from "@/machines/fundsMove.machine";
import type { TxFlowActor } from "@/machines/txFlow.machine";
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

  return (
    <Card title="Funds">
      <p className="stat-label !mt-8 mb-2 block">{status.headline}</p>
      <Notice>{status.detail}</Notice>

      <ul className="my-2">
        {fundsBuckets(funds).map((b) => (
          <li key={b.id} className="mb-1">
            <strong>{fmt(b.amount, 6)} USDC</strong> · {b.label}
            <br />
            <span className="text-sm opacity-70">{b.note}</span>
          </li>
        ))}
      </ul>

      {inFlight.length > 0 && (
        <div className="my-2">
          <p className="stat-label !mt-8 mb-2 block">In transit</p>
          {inFlight.map((m) => (
            <div key={m.id} className="text-sm mb-1">
              {fmt(parseAmountInput(m.amount), 6)} USDC · {MOVE_LABELS[m.kind]} ·{" "}
              {m.status === "delayed" ? "waiting for Hyperliquid" : "landing"}
              {m.note && <span className="opacity-70"> – {m.note}</span>}{" "}
              <Button onClick={() => dismiss(m.id)}>Dismiss</Button>
            </div>
          ))}
        </div>
      )}

      <p className="stat-label !mt-8 mb-2 block">Move funds yourself</p>
      <Notice kind="info">
        These are transactions you sign from your wallet against your Account; they never depend on the backend. Each hop
        can take a minute to land on Hyperliquid.
      </Notice>
      {options.map((o) => (
        <div key={o.kind} className="border-t py-2">
          <div className="flex justify-between">
            <span>{o.label}</span>
            <Button disabled={!o.enabled || active !== null && active !== o.kind} onClick={() => setActive(active === o.kind ? null : o.kind)}>
              {active === o.kind ? "Close" : "Move"}
            </Button>
          </div>
          {!o.enabled && o.disabledReason && <span className="text-sm opacity-70">{o.disabledReason}</span>}
          {active === o.kind && (
            <MoveForm
              key={o.kind}
              option={o}
              account={account}
              bundle={bundle}
              onDone={() => setActive(null)}
            />
          )}
        </div>
      ))}

      <AgentTransfers account={account} funds={funds} />
    </Card>
  );
}

/**
 * Spot <-> perp is done by the Account's agent (a contract can't sign Hyperliquid's usdClassTransfer). The backend does
 * spot -> perp automatically for bridged loan margin; these let the user do either direction on demand.
 */
function AgentTransfers({ account, funds }: { account: Address; funds: FundsSnapshot }) {
  const refresh = useRefreshAll();
  const enabled = funds.agent === "approved";
  const { usdc: usdcPrice } = usePrices();
  const [direction, setDirection] = useState<"spot_to_perp" | "perp_to_spot">("spot_to_perp");
  const [text, setText] = useState("");
  const [started, setStarted] = useState<ReturnType<typeof transferRequest> | null>(null);

  const max = direction === "spot_to_perp" ? funds.coreSpot : funds.perpFree;
  const { amount, error } = validateTransfer(text, max);

  return (
    <div className="border-t mt-3 pt-2">
      <p className="stat-label !mt-8 mb-2 block">Move between spot and perp (through your agent)</p>
      {!enabled && <Notice kind="warn">Enable trading first: only an approved agent can move funds between spot and perp.</Notice>}
      <fieldset disabled={!enabled || !!started}>
        <select value={direction} onChange={(e) => { setDirection(e.target.value as typeof direction); setText(""); }}>
          <option value="spot_to_perp">Spot to perp (available {fmt(funds.coreSpot, 6)} USDC)</option>
          <option value="perp_to_spot">Perp to spot (free {fmt(funds.perpFree, 6)} USDC)</option>
        </select>
        <AmountInput label="Amount" unit="USDC" value={text} onChange={setText} max={max} price={usdcPrice} />
        {error && <Notice kind="error">{error}</Notice>}
      </fieldset>
      {started ? (
        <CommandRunner
          account={account}
          request={started}
          label={direction === "spot_to_perp" ? "Spot to perp" : "Perp to spot"}
          onSettled={() => void refresh()}
          onClose={() => { setStarted(null); setText(""); }}
        />
      ) : (
        <Button className="btn-primary" disabled={!enabled || !amount || !!error || amount.lte(0)} onClick={() => amount && setStarted(transferRequest(direction, amount))}>
          Move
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
  const [started, setStarted] = useState(false);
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
  const canStart = !!amount && amount.gt(0) && errors.length === 0 && !started;

  return (
    <div className="mt-2">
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
        disabled={started}
      />
      <List kind="error" items={errors} />
      {started && amount ? (
        <MoveRun addrs={bundle.protocol} account={account} kind={option.kind} amount={amount.toFixed()} onClose={onDone} />
      ) : (
        <Button className="btn-primary" disabled={!canStart} onClick={() => setStarted(true)}>
          {MOVE_LABELS[option.kind]}
        </Button>
      )}
    </div>
  );
}

function MoveRun({
  addrs,
  account,
  kind,
  amount,
  onClose,
}: {
  addrs: AccountBundle["protocol"];
  account: Address;
  kind: MoveOption["kind"];
  amount: string;
  onClose: () => void;
}) {
  const refresh = useRefreshAll();
  const actor = useActorRef(fundsMoveMachine, { input: { addrs, account, kind, amount } });
  const snap = useSelector(actor, (s) => s);
  const tx = snap.children.moveTx as TxFlowActor | undefined;

  const refreshAndClose = () => {
    void refresh();
    onClose();
  };

  if (snap.matches("snapshotting")) return <Notice>Reading balances…</Notice>;
  if (snap.matches("submitting") && tx) return <TxFlowView actor={tx} />;
  if (snap.matches("landing"))
    return <Notice>Transaction confirmed. Waiting for the funds to show up on their destination…</Notice>;
  if (snap.matches("delayed"))
    return (
      <div>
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
      <div>
        <Notice kind="error">{snap.context.error}</Notice>
        <div className="flex gap-2">
          <Button onClick={() => actor.send({ type: "RETRY" })}>Retry</Button>
          <Button onClick={onClose}>Close</Button>
        </div>
      </div>
    );
  if (snap.matches("landed"))
    return (
      <div>
        <Notice kind="ok">Funds arrived.</Notice>
        <Button onClick={refreshAndClose}>Done</Button>
      </div>
    );
  return (
    <div>
      <Notice>Cancelled.</Notice>
      <Button onClick={onClose}>Close</Button>
    </div>
  );
}
