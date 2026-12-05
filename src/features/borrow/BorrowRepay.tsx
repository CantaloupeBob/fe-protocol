import { useState } from "react";
import type { Address } from "viem";
import { creditorAbi, erc20Abi } from "@/abi";
import { TxFlowRunner } from "@/components/TxFlowView";
import { AmountInput, Button, Card, List, Notice, Stat, tokenValue } from "@/components/ui";
import { BTC_DECIMALS, USDC_DECIMALS } from "@/config/constants";
import {
  checkBorrow,
  checkRepay,
  planDepositBorrow,
  planRepayWithdraw,
  type BorrowDraft,
  type RepayDraft,
} from "@/domain/borrow";
import { fmt, fmtPct, fmtUsd, fromUnits, parseAmountInput, ZERO } from "@/lib/decimal";
import { usePrices, useRefreshAll, useWallet, type AccountBundle } from "@/queries";
import { publicClient } from "@/services/chain/client";
import type { TxStep } from "@/services/chain/tx";

interface Props {
  user: Address;
  account: Address;
  bundle: AccountBundle;
}

type Run = { label: string; plan: () => Promise<TxStep[]> } | null;
type Tab = "borrow" | "repay";

export function BorrowRepayPanel(props: Props) {
  const [tab, setTab] = useState<Tab>("borrow");
  return (
    <Card title="Borrow & repay">
      <div className="flex gap-2 mb-3">
        <Button aria-pressed={tab === "borrow"} onClick={() => setTab("borrow")}>Deposit & borrow</Button>
        <Button aria-pressed={tab === "repay"} onClick={() => setTab("repay")}>Repay & withdraw</Button>
      </div>
      {tab === "borrow" ? <BorrowForm {...props} /> : <RepayForm {...props} />}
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
  const [run, setRun] = useState<Run>(null);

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
    setRun({
      label: "Deposit & borrow",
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

  return (
    <div>
      <Stat label="Wallet mBTC" value={tokenValue(walletBtc, "mBTC", prices.btc, 8)} hint="get more from the Faucet tab" />
      <AmountInput
        label="Collateral to deposit"
        unit="mBTC"
        value={col}
        onChange={setCol}
        max={walletBtc}
        balance={walletBtc}
        price={prices.btc}
        dp={8}
        disabled={!!run}
      />
      <AmountInput
        label="USDC to borrow"
        unit="USDC"
        value={borrow}
        onChange={setBorrow}
        max={check.maxBorrow}
        price={prices.usdc}
        disabled={!!run}
      />
      <AmountInput
        label="…of which sent to Hyperliquid as trading margin"
        unit="USDC"
        value={margin}
        onChange={setMargin}
        max={draft.borrow}
        price={prices.usdc}
        disabled={!!run}
      />

      <div className="my-2 text-sm">
        <Stat label="Sent to your wallet" value={`${fmt(check.walletReceives, 6)} USDC`} />
        <Stat
          label="Arrives on Hyperliquid"
          value={`${fmt(check.core.net, 6)} USDC`}
          hint={
            draft.margin.gt(0)
              ? check.core.fee.gt(0)
                ? `after ${fmt(check.core.fee)} USDC activation fee, lands in spot`
                : "straight to perp, no fee"
              : undefined
          }
        />
        <Stat label="Debt after" value={`${fmt(check.projected.debt, 6)} USDC`} />
        <Stat label="Health factor after" value={check.projected.healthFactor ? fmt(check.projected.healthFactor, 2) : "-"} />
        <Stat label="LTV after" value={fmtPct(check.projected.ltv)} hint={`max ${fmtPct(market.ltv, 0)}`} />
        <Stat
          label="Liquidation price after"
          value={check.projected.liquidationPrice ? fmtUsd(check.projected.liquidationPrice) : "-"}
        />
      </div>

      {touched && <List kind="error" items={check.errors} />}
      <List kind="warn" items={check.warnings} />

      {run ? (
        <TxFlowRunner
          label={run.label}
          plan={run.plan}
          onSuccess={() => {
            void refresh();
            setCol("");
            setBorrow("");
            setMargin("");
          }}
          onClose={() => setRun(null)}
        />
      ) : (
        <Button className="btn-primary" disabled={!check.canSubmit} onClick={start}>
          {draft.depositCol.gt(0) && draft.borrow.gt(0)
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
  const [run, setRun] = useState<Run>(null);

  const { protocol, position, market } = bundle;
  const walletUsdc = wallet ? fromUnits(wallet.usdc, USDC_DECIMALS) : ZERO;

  const draft: RepayDraft = {
    repay: full ? "max" : parseAmountInput(repay),
    withdrawCol: parseAmountInput(withdraw) ?? ZERO,
  };
  const check = checkRepay(draft, { position, market, walletUsdc });
  const touched = full || repay !== "" || withdraw !== "";

  const start = () =>
    setRun({
      label: "Repay & withdraw",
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
      <Stat label="Debt" value={tokenValue(position.debt, "USDC", prices.usdc)} />
      <Stat label="Wallet USDC" value={tokenValue(walletUsdc, "USDC", prices.usdc)} hint="repayments are paid from your wallet" />
      {walletUsdc.lt(position.debt) && position.debt.gt(0) && (
        <Notice kind="info">
          Your wallet holds less USDC than you owe. If the rest is on Hyperliquid, bring it back with the Funds panel
          first.
        </Notice>
      )}

      <label className="block mb-2">
        <input type="checkbox" checked={full} disabled={!!run} onChange={(e) => setFull(e.target.checked)} /> Repay in full
      </label>
      {!full && (
        <AmountInput
          label="USDC to repay"
          unit="USDC"
          value={repay}
          onChange={setRepay}
          max={position.debt.lt(walletUsdc) ? position.debt : walletUsdc}
          balance={walletUsdc}
          price={prices.usdc}
          disabled={!!run}
        />
      )}
      <AmountInput
        label="Collateral to take back"
        unit="mBTC"
        value={withdraw}
        onChange={setWithdraw}
        max={check.maxWithdraw}
        price={prices.btc}
        disabled={!!run}
      />

      <Stat label="Repaying" value={`${fmt(check.repayAmount, 6)} USDC`} />
      {touched && <List kind="error" items={check.errors} />}
      <List kind="warn" items={check.warnings} />

      {run ? (
        <TxFlowRunner
          label={run.label}
          plan={run.plan}
          onSuccess={() => {
            void refresh();
            setRepay("");
            setWithdraw("");
            setFull(false);
          }}
          onClose={() => setRun(null)}
        />
      ) : (
        <Button className="btn-primary" disabled={!check.canSubmit} onClick={start}>
          {check.repayAmount.gt(0) && draft.withdrawCol.gt(0)
            ? "Repay & withdraw"
            : check.repayAmount.gt(0)
              ? "Repay"
              : "Withdraw collateral"}
        </Button>
      )}
    </div>
  );
}
