import { useState } from "react";
import { useTxFlow } from "@/store/flows";
import { useAccount } from "wagmi";
import { erc20Abi } from "@/abi";
import { ConnectButton } from "@/components/ConnectButton";
import {
  AmountInput,
  Button,
  Card,
  Delta,
  List,
  Meter,
  Metrics,
  Notice,
  Overview,
  PageHeader,
  Row,
  Segmented,
  Stat,
  tokenValue,
} from "@/components/ui";
import { Token } from "@/components/Token";
import { TxFlowView } from "@/components/TxFlowView";
import { RateModelCard } from "./RateModel";
import { planDeposit, planWithdraw } from "@/domain/lend";
import { validateDeposit, validateWithdraw } from "@/domain/market";
import { fmtApr, fmtPct, fmtUsd, parseAmountInput, ZERO } from "@/lib/decimal";
import { userMessage } from "@/lib/errors";
import { useLender, useMarket, usePrices, useProtocol, useRefreshAll } from "@/queries";
import { publicClient } from "@/services/chain/client";

/** Pool-level headline figures, the first thing a lender compares. */
export function MarketStats() {
  const { data: m, isLoading, error } = useMarket();
  if (isLoading) return <Card><p className="empty !py-4">Loading pool…</p></Card>;
  if (error || !m)
    return (
      <Card>
        <Notice kind="error">Couldn't load the pool: {error ? userMessage(error) : "try again shortly."}</Notice>
      </Card>
    );
  return (
    <Card title={<Token symbol="USDC">USDC lending pool</Token>}>
      <Metrics>
        <Stat hero label="Total supplied" value={fmtUsd(m.totalSupplied)} />
        <Stat hero label="Supply APY" value={fmtApr(m.supplyApy)} tone="ok" />
        <Stat label="Borrow APY" value={fmtApr(m.borrowApy)} />
        <Stat label="Available liquidity" value={fmtUsd(m.available)} />
      </Metrics>
      <div className="mt-6">
        <div className="flex justify-between text-xs text-fog">
          <span className="stat-label">Utilization</span>
          <span className="tabular-nums">{fmtPct(m.utilization)}</span>
        </div>
        <Meter value={m.utilization.toNumber()} label="Utilization" />
      </div>
    </Card>
  );
}

function MarketDetails() {
  const { data: m } = useMarket();
  if (!m) return null;
  return (
    <Card title="Market details">
      <Row label="Collateral" value={<Token symbol="WBTC">WBTC</Token>} />
      <Row label="Total borrowed" value={fmtUsd(m.totalBorrowed)} />
      <Row label="Max LTV" value={fmtPct(m.ltv, 0)} />
      <Row label="Liquidation threshold" value={fmtPct(m.liquidationThreshold, 0)} />
      <Row label="Liquidation bonus" value={fmtPct(m.liquidationBonus, 0)} />
      <Row label="Deposit cap" value={m.depositCap ? fmtUsd(m.depositCap) : "None"} />
      <Row label="Borrow cap" value={m.borrowCap ? fmtUsd(m.borrowCap) : "None"} />
      <p className="mt-4 text-xs text-slate-soft">
        Lenders earn the borrow interest pro rata.
      </p>
    </Card>
  );
}

function LenderPosition() {
  const { address } = useAccount();
  const { data: lender } = useLender(address);
  const { usdc: usdcPrice } = usePrices();
  if (!address || !lender) return null;
  return (
    <Card title="Your supply">
      <Metrics>
        <Stat hero label="Supplied" value={fmtUsd(lender.supplied, 2)} />
        <Stat label="Withdrawable now" value={fmtUsd(lender.withdrawable, 2)} hint="limited by idle pool cash" />
        <Stat label="Wallet" value={tokenValue(lender.walletUsdc, "USDC", null, 2)} hint={usdcPrice ? fmtUsd(lender.walletUsdc.mul(usdcPrice)) : undefined} />
      </Metrics>
    </Card>
  );
}

type Mode = "deposit" | "withdraw";

/** Supply / withdraw action card. */
export function LenderPanel() {
  const { address } = useAccount();
  const { data: lender } = useLender(address);
  const { data: market } = useMarket();
  const protocol = useProtocol().data;
  const refresh = useRefreshAll();
  const { usdc: usdcPrice } = usePrices();

  const [mode, setMode] = useState<Mode>("deposit");
  const [text, setText] = useState("");
  const { flow: run, start: startFlow, close: closeRun } = useTxFlow("lend");

  if (!address)
    return (
      <Card title="Supply USDC">
        <Notice>Connect your wallet to lend.</Notice>
        <div className="mt-5">
          <ConnectButton />
        </div>
      </Card>
    );
  if (!lender || !protocol) return <Card title="Supply USDC"><p className="empty !py-4">Loading…</p></Card>;

  const amount = parseAmountInput(text);
  const error = text === "" ? null : mode === "deposit" ? validateDeposit(amount, lender) : validateWithdraw(amount, lender);
  const canSubmit = !!amount && amount.gt(0) && !error && !run;
  const delta = amount && amount.gt(0) ? amount : ZERO;
  const suppliedAfter = mode === "deposit" ? lender.supplied.plus(delta) : lender.supplied.minus(delta);

  const start = () => {
    if (!amount) return;
    if (mode === "deposit") {
      startFlow({
        label: "Supply",
        onSuccess: () => {
          void refresh();
          setText("");
        },
        plan: async () => {
          const allowance = await publicClient.readContract({
            address: protocol.usdc,
            abi: erc20Abi,
            functionName: "allowance",
            args: [address, protocol.creditor],
          });
          return planDeposit({ usdc: protocol.usdc, creditor: protocol.creditor, user: address }, amount, allowance);
        },
      });
    } else {
      startFlow({
        label: "Withdraw",
        onSuccess: () => {
          void refresh();
          setText("");
        },
        plan: async () => planWithdraw({ creditor: protocol.creditor, user: address }, amount),
      });
    }
  };

  return (
    <Card>
      <Segmented
        variant="tabs"
        value={mode}
        disabled={!!run}
        onChange={(m) => {
          setMode(m);
          setText("");
        }}
        options={[
          { value: "deposit", label: "Supply" },
          { value: "withdraw", label: "Withdraw" },
        ]}
      />

      <AmountInput
        label={mode === "deposit" ? "Amount to supply" : "Amount to withdraw"}
        unit="USDC"
        value={text}
        onChange={setText}
        max={mode === "deposit" ? lender.walletUsdc : lender.withdrawable}
        balance={lender.walletUsdc}
        price={usdcPrice}
        disabled={!!run}
      />

      <Overview>
        <Row label="Supply APY" value={market ? fmtApr(market.supplyApy) : "-"} tone="ok" />
        <Row
          label="Supplied"
          value={
            // Don't project a balance the transaction can't produce (e.g. withdrawing more than is supplied).
            error ? fmtUsd(lender.supplied, 2) : <Delta from={fmtUsd(lender.supplied, 2)} to={fmtUsd(suppliedAfter, 2)} />
          }
        />
        {mode === "withdraw" && <Row label="Withdrawable now" value={fmtUsd(lender.withdrawable, 2)} />}
      </Overview>

      {error && <List kind="error" items={[error]} />}
      {mode === "withdraw" && lender.supplied.gt(lender.withdrawable) && (
        <Notice kind="info">Part of your deposit is currently lent out. You can withdraw it as borrowers repay.</Notice>
      )}

      {run ? (
        <TxFlowView actor={run} onClose={closeRun} />
      ) : (
        <Button className="btn-primary btn-block mt-2" disabled={!canSubmit} onClick={start}>
          {text === "" ? "Enter an amount" : mode === "deposit" ? "Supply USDC" : "Withdraw USDC"}
        </Button>
      )}
    </Card>
  );
}

export function LendPage(_props: { path?: string }) {
  return (
    <>
      <PageHeader title="Lend" subtitle="Supply USDC to the pool and earn the interest borrowers pay." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px] lg:grid-rows-[auto_1fr] items-start">
        <div className="lg:col-start-1 [&>.panel]:mb-0 grid gap-6 content-start">
          <MarketStats />
          <LenderPosition />
        </div>
        <div className="lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:self-start lg:sticky lg:top-6 [&>.panel]:mb-0">
          <LenderPanel />
        </div>
        <div className="lg:col-start-1 [&>.panel]:mb-0 grid gap-6 content-start min-w-0">
          <RateModelCard />
          <MarketDetails />
        </div>
      </div>
    </>
  );
}
