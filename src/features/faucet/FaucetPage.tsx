import { useActorRef, useSelector } from "@xstate/react";
import { useAccount } from "wagmi";
import { SignedRequestView } from "@/components/SignedRequestView";
import { Button, Card, Notice, Stat } from "@/components/ui";
import { BTC_DECIMALS } from "@/config/constants";
import { fmt, fromUnits } from "@/lib/decimal";
import { faucetMachine } from "@/machines/faucet.machine";
import type { SignedRequestActor } from "@/machines/signedRequest.machine";
import { useRefreshAll, useWallet } from "@/queries";
import { useEffect } from "react";

export function FaucetPage(_props: { path?: string }) {
  const { address } = useAccount();
  if (!address) {
    return (
      <Card title="mBTC faucet">
        <Notice>Connect your wallet to request test BTC.</Notice>
      </Card>
    );
  }
  return <Faucet key={address} address={address} />;
}

function Faucet({ address }: { address: `0x${string}` }) {
  const refresh = useRefreshAll();
  const wallet = useWallet(address, undefined).data;
  const actor = useActorRef(faucetMachine, { input: { address } });
  const snap = useSelector(actor, (s) => s);
  const child = snap.children.drip as SignedRequestActor | undefined;

  useEffect(() => {
    if (snap.matches("dripped") || snap.matches("unconfirmed")) void refresh();
  }, [snap, refresh]);

  const next = snap.context.result?.nextEligibleAt;

  return (
    <Card title="mBTC faucet">
      <p className="mb-2 text-sm">
        mBTC is a mock BTC token used as collateral on testnet. It can only be minted by the protocol admin, so this asks
        the API to mint some to your wallet.
      </p>
      <Stat label="Your mBTC" value={wallet ? fmt(fromUnits(wallet.btc, BTC_DECIMALS), 8) : "…"} />

      {(snap.matches("idle") || snap.matches("dripped") || snap.matches("unconfirmed")) && (
        <Button onClick={() => actor.send({ type: "DRIP" })}>Request mBTC</Button>
      )}
      {snap.matches("requesting") && child && <SignedRequestView actor={child} label="Request mBTC" />}
      {snap.matches("confirming") && <Notice>Mint transaction sent. Waiting for confirmation…</Notice>}
      {snap.matches("dripped") && (
        <Notice kind="ok">
          Received {snap.context.result?.amount} mBTC.{next ? ` Next drip available ${new Date(next).toLocaleString()}.` : ""}
        </Notice>
      )}
      {snap.matches("unconfirmed") && (
        <Notice kind="warn">
          The mint was submitted but we couldn't confirm it ({snap.context.error?.message}). Your balance will update
          when it lands.
        </Notice>
      )}
    </Card>
  );
}
