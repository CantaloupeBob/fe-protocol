import { useState, type ReactNode } from "react";
import { useTxFlow } from "@/store/flows";
import type { Address } from "viem";
import { creditorAbi, erc20Abi } from "@/abi";
import { Token } from "@/components/Token";
import { TxFlowView } from "@/components/TxFlowView";
import { toast } from "@/store/toast";
import { refreshUntilCoreChanges } from "@/lib/queryClient";
import { AmountInput, Button, Card, Delta, List, Notice, Overview, Row, Segmented, healthTone, tokenValue } from "@/components/ui";
import { BTC_DECIMALS, USDC_DECIMALS } from "@/config/constants";
import {
  checkBorrow,
  checkRepay,
  planDepositBorrow,
  planRepayWithdraw,
  type BorrowDraft,
  type RepayDraft,
} from "@/domain/borrow";
import { fmt, fmtApr, fmtPct, fmtUsd, fromUnits, parseAmountInput, ZERO } from "@/lib/decimal";
import { usePrices, useRefreshAll, useWallet, type AccountBundle } from "@/queries";
import { publicClient } from "@/services/chain/client";

interface Props {
  user: Address;
  account: Address;
  bundle: AccountBundle;
}

export type ActionTab = "borrow" | "repay" | "trade";

/** The sticky action card: borrow, repay, or protection (the trigger ticket ticket is passed in as `trade`). */
export function ActionPanel({
  tab,
  onTab,
  trade,
  tradeBadge,
  ...props
}: Props & { tab: ActionTab; onTab: (t: ActionTab) => void; trade: ReactNode; tradeBadge?: number }) {
  return (
    <Card>
      <Segmented
        variant="tabs"
        value={tab}
        onChange={onTab}
        options={[
          { value: "borrow", label: "Borrow" },
          { value: "repay", label: "Repay" },
          {
            value: "trade",
            label: (
              <>
                Protection
                {tradeBadge ? <span className="ml-1.5 text-lime">{tradeBadge}</span> : null}
              </>
            ),
          },
        ]}
      />
      {tab === "borrow" ? <BorrowForm {...props} /> : tab === "repay" ? <RepayForm {...props} /> : trade}
    </Card>
  );
}

function BorrowForm({ user, account, bundle }: Props) {
  const wallet = useWallet(user, account).data;
  const prices = usePrices();
  const refresh = useRefreshAll();
  const [col, setCol] = useState("");
  const [borrow, setBorrow] = useState("");
  const [margin, setMargin] = useState("");
  const [sendMargin, setSendMargin] = useState(false);
  const { flow: run, start: startRun, close: closeRun } = useTxFlow("borrow");

  const { protocol, raw, position, market } = bundle;
  const walletBtc = wallet ? fromUnits(wallet.btc, BTC_DECIMALS) : ZERO;

  const draft: BorrowDraft = {
    depositCol: parseAmountInput(col) ?? ZERO,
    borrow: parseAmountInput(borrow) ?? ZERO,
    margin: parseAmountInput(margin) ?? ZERO,
  };
  const check = checkBorrow(draft, { position, market, walletBtc, coreActive: raw.coreActive });
  const touched = col !== "" || borrow !== "" || margin !== "";

  const start = () =>
    startRun({
      label: "Deposit & borrow",
      // With margin, the transaction confirming isn't the end: the toast stays pending until the funds reach Core.
      deferSuccess: draft.margin.gt(0)
        ? { message: "Confirmed. Waiting for the margin to arrive on Hyperliquid…" }
        : undefined,
      onSuccess: (_hashes, toastId) => {
        void refresh();
        if (draft.margin.gt(0)) {
          const core = raw.core ? raw.core.spotUsdc + raw.core.perpEquityUsdc : null;
          void refreshUntilCoreChanges(account, core).then((landed) =>
            toast.success(toastId, {
              title: "Deposit & borrow succeeded",
              message: landed
                ? "Margin arrived on Hyperliquid."
                : "The loan is confirmed. The margin hasn't shown up on Hyperliquid yet; it is still on its way.",
            }),
          );
        }
        setCol("");
        setBorrow("");
        setMargin("");
        setSendMargin(false);
      },
      plan: async () => {
        const allowance = await publicClient.readContract({
          address: protocol.mockBtc,
          abi: erc20Abi,
          functionName: "allowance",
          args: [user, account],
        });
        return planDepositBorrow(
          { account, usdc: protocol.usdc, btc: protocol.mockBtc, creditor: protocol.creditor },
          draft,
          allowance,
        );
      },
    });

  const hf = (v: typeof position.healthFactor) => (v ? fmt(v, 2) : "∞");
  const usd = (v: typeof position.liquidationPrice) => (v ? fmtUsd(v) : "-");

  return (
    <div>
      <AmountInput
        label="Deposit collateral"
        unit="WBTC"
        value={col}
        onChange={setCol}
        max={walletBtc}
        balance={walletBtc}
        price={prices.btc}
        dp={8}
        disabled={!!run}
      />
      <AmountInput
        label="Borrow"
        unit="USDC"
        value={borrow}
        onChange={(v) => {
          setBorrow(v);
          if (!sendMargin) setMargin("");
        }}
        max={check.maxBorrow}
        price={prices.usdc}
        disabled={!!run}
      />

      <label className="flex items-center gap-2 text-sm text-ivory-dim">
        <input
          type="checkbox"
          checked={sendMargin}
          disabled={!!run}
          onChange={(e) => {
            setSendMargin(e.target.checked);
            if (!e.target.checked) setMargin("");
          }}
        />
        <span>
          Send part to <Token symbol="Hyperliquid">Hyperliquid</Token> as trading margin
        </span>
      </label>
      {sendMargin && (
        <AmountInput
          label="Margin to Hyperliquid"
          unit="USDC"
          value={margin}
          onChange={setMargin}
          max={draft.borrow}
          price={prices.usdc}
          disabled={!!run}
        />
      )}

      <Overview>
        <Row
          label="Health factor"
          value={<Delta from={hf(position.healthFactor)} to={hf(check.projected.healthFactor)} />}
          tone={healthTone(check.projected.healthFactor)}
        />
        <Row
          label="Loan to value"
          value={<Delta from={fmtPct(position.currentLtv)} to={fmtPct(check.projected.ltv)} />}
        />
        <Row label="Debt" value={<Delta from={fmt(position.debt, 2)} to={`${fmt(check.projected.debt, 2)} USDC`} />} />
        <Row
          label="Liquidation price"
          value={<Delta from={usd(position.liquidationPrice)} to={usd(check.projected.liquidationPrice)} />}
        />
        <Row label="Borrow APY" value={fmtApr(market.borrowApy)} />
        {draft.borrow.gt(0) && <Row label="To your wallet" value={`${fmt(check.walletReceives, 2)} USDC`} />}
        {draft.margin.gt(0) && (
          <Row
            label={<Token symbol="Hyperliquid">To Hyperliquid</Token>}
            value={
              <>
                {fmt(check.core.net, 2)} USDC
                <span className="block text-xs text-slate-soft">
                  {check.core.fee.gt(0)
                    ? `after ${fmt(check.core.fee)} USDC activation fee, lands in spot`
                    : "straight to perp, no fee"}
                </span>
              </>
            }
          />
        )}
      </Overview>

      {touched && <List kind="error" items={check.errors} />}
      <List kind="warn" items={check.warnings} />

      {run ? (
        <TxFlowView actor={run} onClose={closeRun} />
      ) : (
        <Button className="btn-primary btn-block" disabled={!check.canSubmit} onClick={start}>
          {!touched
            ? "Enter an amount"
            : draft.depositCol.gt(0) && draft.borrow.gt(0)
            ? "Deposit & borrow"
            : draft.depositCol.gt(0)
              ? "Deposit collateral"
              : "Borrow"}
        </Button>
      )}
    </div>
  );
}

function RepayForm({ user, account, bundle }: Props) {
  const wallet = useWallet(user, account).data;
  const prices = usePrices();
  const refresh = useRefreshAll();
  const [repay, setRepay] = useState("");
  const [full, setFull] = useState(false);
  const [withdraw, setWithdraw] = useState("");
  const { flow: run, start: startRun, close: closeRun } = useTxFlow("repay");

  const { protocol, position, market } = bundle;
  const walletUsdc = wallet ? fromUnits(wallet.usdc, USDC_DECIMALS) : ZERO;

  const draft: RepayDraft = {
    repay: full ? "max" : parseAmountInput(repay),
    withdrawCol: parseAmountInput(withdraw) ?? ZERO,
  };
  const check = checkRepay(draft, { position, market, walletUsdc });
  const touched = full || repay !== "" || withdraw !== "";

  const start = () =>
    startRun({
      label: "Repay & withdraw",
      onSuccess: () => {
        void refresh();
        setRepay("");
        setWithdraw("");
        setFull(false);
      },
      plan: async () => {
        const [debtRaw, allowance] = await Promise.all([
          publicClient.readContract({
            address: protocol.creditor,
            abi: creditorAbi,
            functionName: "currentDebt",
            args: [account],
          }),
          publicClient.readContract({
            address: protocol.usdc,
            abi: erc20Abi,
            functionName: "allowance",
            args: [user, account],
          }),
        ]);
        return planRepayWithdraw(
          { account, usdc: protocol.usdc, btc: protocol.mockBtc, creditor: protocol.creditor },
          draft,
          debtRaw,
          allowance,
        );
      },
    });

  return (
    <div>
      <Overview title="Outstanding">
        <Row label="Debt" value={tokenValue(position.debt, "USDC", null, 2)} />
        <Row label="Wallet USDC" value={tokenValue(walletUsdc, "USDC", null, 2)} />
        <Row label="Collateral" value={<Token symbol="WBTC">{fmt(position.colAmount, 8)} WBTC</Token>} />
      </Overview>
      {walletUsdc.lt(position.debt) && position.debt.gt(0) && (
        <Notice kind="info">
          Your wallet holds less USDC than you owe. If the rest is on Hyperliquid, bring it back under Funds first.
        </Notice>
      )}

      {!full && (
        <AmountInput
          label="Repay"
          unit="USDC"
          value={repay}
          onChange={setRepay}
          max={position.debt.lt(walletUsdc) ? position.debt : walletUsdc}
          balance={walletUsdc}
          price={prices.usdc}
          disabled={!!run}
        />
      )}
      <label className="flex items-center gap-2 text-sm text-ivory-dim my-3">
        <input type="checkbox" checked={full} disabled={!!run} onChange={(e) => setFull(e.target.checked)} /> Repay in full
        (including interest accrued until the transaction lands)
      </label>
      <AmountInput
        label="Withdraw collateral"
        unit="WBTC"
        value={withdraw}
        onChange={setWithdraw}
        max={check.maxWithdraw}
        price={prices.btc}
        dp={8}
        disabled={!!run}
      />

      <Overview>
        <Row label="Repaying" value={`${fmt(check.repayAmount, 6)} USDC`} />
        <Row
          label="Debt"
          value={<Delta from={fmt(position.debt, 2)} to={`${fmt(position.debt.minus(check.repayAmount).clamp(0, Infinity), 2)} USDC`} />}
        />
        <Row
          label="Collateral"
          value={
            <Delta
              from={fmt(position.colAmount, 8)}
              to={`${fmt(position.colAmount.minus(draft.withdrawCol).clamp(0, Infinity), 8)} WBTC`}
            />
          }
        />
      </Overview>
      {touched && <List kind="error" items={check.errors} />}
      <List kind="warn" items={check.warnings} />

      {run ? (
        <TxFlowView actor={run} onClose={closeRun} />
      ) : (
        <Button className="btn-primary btn-block" disabled={!check.canSubmit} onClick={start}>
          {!touched
            ? "Enter an amount"
            : check.repayAmount.gt(0) && draft.withdrawCol.gt(0)
            ? "Repay & withdraw"
            : check.repayAmount.gt(0)
              ? "Repay"
              : "Withdraw collateral"}
        </Button>
      )}
    </div>
  );
}
