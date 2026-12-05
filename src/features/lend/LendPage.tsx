import { useState } from "react";
import { useAccount } from "wagmi";
import { erc20Abi } from "@/abi";
import { Button, Card, List, Notice, Stat, StatGrid, AmountInput, tokenValue } from "@/components/ui";
import { TxFlowRunner } from "@/components/TxFlowView";
import { planDeposit, planWithdraw } from "@/domain/lend";
import { validateDeposit, validateWithdraw } from "@/domain/market";
import { fmtApr, fmtPct, fmtUsd, parseAmountInput } from "@/lib/decimal";
import { userMessage } from "@/lib/errors";
import { useLender, useMarket, usePrices, useProtocol, useRefreshAll } from "@/queries";
import { publicClient } from "@/services/chain/client";
import type { TxStep } from "@/services/chain/tx";

export function MarketStats() {
  const { data: m, isLoading, error } = useMarket();
  if (isLoading) return <Card title="Pool">Loading…</Card>;
  if (error || !m) return <Card title="Pool"><Notice kind="error">Couldn't load the pool: {error ? userMessage(error) : "try again shortly."}</Notice></Card>;
  return (
    <Card title="USDC lending pool">
      <StatGrid>
      <Stat label="Total supplied" value={fmtUsd(m.totalSupplied)} />
      <Stat label="Total borrowed" value={fmtUsd(m.totalBorrowed)} />
      <Stat label="Available to withdraw / borrow" value={fmtUsd(m.available)} />
      <Stat label="Utilization" value={fmtPct(m.utilization)} />
      <Stat label="Supply APR" value={fmtApr(m.supplyApr)} hint="what lenders earn" />
      <Stat label="Borrow APR" value={fmtApr(m.borrowApr)} />
      <Stat label="Max LTV" value={fmtPct(m.ltv, 0)} />
      <Stat label="Liquidation threshold" value={fmtPct(m.liquidationThreshold, 0)} />
      <Stat label="Deposit cap" value={m.depositCap ? fmtUsd(m.depositCap) : "None"} />
      </StatGrid>
    </Card>
  );
}

type Mode = "deposit" | "withdraw";

export function LenderPanel() {
  const { address } = useAccount();
  const { data: lender } = useLender(address);
  const protocol = useProtocol().data;
  const refresh = useRefreshAll();
  const { usdc: usdcPrice } = usePrices();

  const [mode, setMode] = useState<Mode>("deposit");
  const [text, setText] = useState("");
  const [run, setRun] = useState<{ label: string; plan: () => Promise<TxStep[]> } | null>(null);

  if (!address) return <Card title="Your position"><Notice>Connect your wallet to lend.</Notice></Card>;
  if (!lender || !protocol) return <Card title="Your position">Loading…</Card>;

  const amount = parseAmountInput(text);
  const error = text === "" ? null : mode === "deposit" ? validateDeposit(amount, lender) : validateWithdraw(amount, lender);
  const canSubmit = !!amount && amount.gt(0) && !error && !run;

  const start = () => {
    if (!amount) return;
    if (mode === "deposit") {
      setRun({
        label: "Deposit",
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
      setRun({ label: "Withdraw", plan: async () => planWithdraw({ creditor: protocol.creditor, user: address }, amount) });
    }
  };

  return (
    <Card title="Your position">
      <StatGrid>
        <Stat hero label="Supplied" value={fmtUsd(lender.supplied, 6)} />
        <Stat label="Wallet USDC" value={tokenValue(lender.walletUsdc, "USDC", usdcPrice)} />
        <Stat label="Withdrawable now" value={fmtUsd(lender.withdrawable, 6)} hint="limited by idle cash in the pool" />
      </StatGrid>

      <div className="flex gap-2 mt-6">
        <Button disabled={!!run} onClick={() => { setMode("deposit"); setText(""); }} aria-pressed={mode === "deposit"}>Deposit</Button>
        <Button disabled={!!run} onClick={() => { setMode("withdraw"); setText(""); }} aria-pressed={mode === "withdraw"}>Withdraw</Button>
      </div>

      <AmountInput
        label={mode === "deposit" ? "Amount to deposit" : "Amount to withdraw"}
        unit="USDC"
        value={text}
        onChange={setText}
        max={mode === "deposit" ? lender.walletUsdc : lender.withdrawable}
        balance={lender.walletUsdc}
        price={usdcPrice}
        disabled={!!run}
      />
      {error && <List kind="error" items={[error]} />}
      {mode === "withdraw" && lender.supplied.gt(lender.withdrawable) && (
        <Notice kind="info">
          Part of your deposit is currently lent out. You can withdraw it as borrowers repay.
        </Notice>
      )}

      {run ? (
        <TxFlowRunner
          key={run.label + text}
          label={run.label}
          plan={run.plan}
          onSuccess={() => { void refresh(); setText(""); }}
          onClose={() => setRun(null)}
        />
      ) : (
        <Button className="btn-primary" disabled={!canSubmit} onClick={start}>
          {mode === "deposit" ? "Deposit" : "Withdraw"}
        </Button>
      )}
    </Card>
  );
}

export function LendPage(_props: { path?: string }) {
  return (
    <div>
      <MarketStats />
      <LenderPanel />
    </div>
  );
}
